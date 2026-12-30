# Audit — Suppression logique (soft delete)

**Date :** 15 décembre 2026
**Branche :** `feat/soft-delete` (identique à `develop` au moment de l'audit, commit `f38429d`)
**Périmètre :** extension Prisma, suppressions en cascade des modules, routes, page frontend « Demandes de suppression »
**Méthode :** lecture du code, puis scénarios exécutés sur une base PGlite qui reçoit toutes les migrations et utilise le client Prisma de l'application, avec les mêmes extensions qu'en production (voir § 5).
**Mise à jour du 16 décembre 2026 :** la refonte est mergée dans `develop`. Le circuit de suppression livré est décrit au § 6, l'état de chaque constat au § 7.
**Mise à jour du 20 décembre 2026 :** les permissions des demandes ont été revues par la fonctionnalité « authentification » (`80f3170`) : `suppression.demander` devient `suppression.creer`, et `suppression.lire` et `suppression.rejeter` apparaissent. Le mode mock du frontend est supprimé. Voir § 6 « API et permissions ».

---

## 1. Résumé

La suppression logique repose sur un bon principe : on ne supprime jamais physiquement une ligne, une demande doit être validée, et la logique est centralisée dans une extension Prisma. Dans la pratique, le fonctionnement actuel pose trois problèmes bloquants :

1. **Valider la suppression d'un prestataire échoue toujours** (erreur 409).
2. **Valider la suppression d'un parent échoue dès qu'un de ses enfants a déjà été supprimé.** C'est le cas d'un lieu ou d'une catégorie dont un prestataire a été supprimé, d'un agent dont un membre de la famille a été supprimé, ou d'une direction dont un service a été supprimé.
3. **Aucun contrôle des droits.** N'importe quel utilisateur connecté peut demander une suppression puis la valider lui-même, ce qui retire tout son sens à l'étape d'approbation.

À cela s'ajoutent des fuites de lignes supprimées dans les lectures de relations, des contraintes d'unicité qui empêchent de recréer une ligne supprimée, et des opérations qui « réussissent » sans rien faire.

| # | Constat | Gravité | Vérifié |
|---|---|---|---|
| S1 | Validation de la suppression d'un prestataire toujours en échec | Critique | Oui (scénario Z) |
| S2 | Validation d'un parent impossible si un enfant est déjà supprimé | Critique | Oui (scénario A) |
| S3 | Pas de permission ni de séparation demandeur / validateur | Critique | Lecture du code |
| S4 | Les relations chargées (`include` / `select`) contiennent les lignes supprimées | Majeur | Oui (scénario B) |
| S5 | Les contraintes d'unicité empêchent de recréer une ligne supprimée | Majeur | Oui (scénario C) |
| S6 | On peut rattacher une nouvelle ligne à un parent supprimé | Majeur | Oui (scénario G) |
| S7 | Rejeter la demande d'un parent annule aussi les demandes propres à ses enfants | Majeur | Oui (scénario F) |
| S8 | Demander ou rejeter sur une ligne absente répond « succès » sans rien faire | Majeur | Oui (scénarios I, J, K) |
| S9 | Lecture d'une ligne supprimée : erreur 410 au lieu d'un résultat vide | Mineur | Oui (scénario D) |
| S10 | Les lignes en attente de suppression restent modifiables | À décider | Oui (scénario E) |
| S11 | Nommage trompeur : `REJETE` signifie « suppression validée » | Mineur | Lecture du code |
| S12 | La colonne `cause_suppression` existe mais n'est jamais renseignée | Mineur | Lecture du code |
| S13 | Fichiers effacés du disque à la validation | À décider | Lecture du code |
| S14 | Presque aucun test sur les parcours de suppression | Majeur | Lecture du code |
| S15 | Page frontend fragile et pauvre en informations | Mineur | Lecture du code |

---

## 2. Fonctionnement actuel

### 2.1 Cycle de vie d'une ligne

La colonne `suppressionStatut` (enum `identifiant.suppression_statut`) existe sur 15 modèles :

```
null ──requestDeletion──▶ EN_ATTENTE ──validateDeletion──▶ REJETE (= supprimée)
                              │
                              └──rejectDeletion──▶ null
```

- `null` : la ligne est active.
- `EN_ATTENTE` : une suppression a été demandée. La ligne **reste visible et modifiable**.
- `REJETE` : la suppression a été validée. La ligne devient invisible pour l'application.
- Depuis `db84e10`, `rejectDeletion` ne fait revenir à `null` que les lignes `EN_ATTENTE`. Une suppression validée ne peut plus être annulée.

### 2.2 Extension Prisma — [soft-delete.extension.ts](../../../src/infrastructure/prisma/extension/soft-delete.extension.ts)

- **Modèles concernés :** ceux qui ont la colonne `suppressionStatut` et qui figurent dans `SOFT_DELETE_CONFIG` ([prisma.service.ts](../../../src/infrastructure/prisma/prisma.service.ts)).
- **Lectures** (`findMany`, `count`, `aggregate`, `groupBy`) : la condition `suppressionStatut IS NULL OR = EN_ATTENTE` est ajoutée.
- **Lectures d'une seule ligne** (`findUnique`, `findFirst`, avec ou sans `OrThrow`) : même filtre. Si rien n'est trouvé, une requête interne vérifie si la ligne existe à l'état `REJETE`, et lève dans ce cas `EntityDeletedError`, renvoyé par l'API en **410 Gone**.
- **Écritures** : on ne peut pas écrire `REJETE` en dehors de `validateDeletion` (`DeletionValidationRequiredError`, 400). On ne peut pas modifier une ligne `REJETE` (410).
- **Suppression physique** : `delete` et `deleteMany` sont interdits sur ces modèles (`HardDeleteForbiddenError`, 400).
- **Méthodes ajoutées** sur chaque modèle : `requestDeletion`, `validateDeletion`, `rejectDeletion`.
- **Contexte** : deux `AsyncLocalStorage` servent l'un à autoriser l'écriture de `REJETE` pendant une validation, l'autre à éviter la récursion de la requête interne.
- **Erreurs** : [soft-delete.errors.ts](../../../src/common/errors/soft-delete.errors.ts), transformées en réponses HTTP par [soft-delete-exception.filter.ts](../../../src/common/filters/soft-delete-exception.filter.ts).

### 2.3 Suppression en cascade (« arbres »)

Chaque module construit la liste des lignes à traiter (`DeletionNode[]`), puis [executeSoftDeletion](../../../src/infrastructure/prisma/soft-deletion.repository.ts) applique la même action à chacune, dans une transaction.

| Racine | Lignes entraînées | Fichier |
|---|---|---|
| Agent | personne, bénéficiaire, attestations, membres de la famille (et leur personne, bénéficiaire, attestations) | `agent.repository.ts` → `applyDeletionTree` |
| Conjoint / enfant | famille, personne, bénéficiaire, attestations | `agent-family.repository.ts` → `applyMemberDeletion` |
| Prestataire / lieu / catégorie de prestataire | prestataires, attestations | `provider-deletion.repository.ts` |
| Direction / service / agence | services, structure organisationnelle ; à la validation, les agents concernés sont détachés (`serviceID` / `structureID` → `null`) | `structure-deletion.repository.ts` |
| Catégorie d'agent | — | `agent-category.delete.ts` |

Après la validation, les fichiers liés (carte professionnelle, carte sociale, convention) sont **effacés du disque**.

### 2.4 Routes

Pour chaque ressource : `DELETE /<ressource>/:id` (demande), `POST …/deletion-validation`, `POST …/deletion-rejection` et `GET /<ressource>/deletion-requests`. Cela fait 12 routes `DELETE` et 9 routes de validation.

### 2.5 Frontend

[DeletionRequestsPage.tsx](../../../../memoire-fd/src/features/deletions/presentation/pages/DeletionRequestsPage.tsx) appelle les 10 listes `deletion-requests` en parallèle, les fusionne, et propose deux boutons : « Valider la suppression » (avec confirmation) et « Rejeter ».

---

## 3. Constats détaillés

### S1 — Valider la suppression d'un prestataire échoue toujours · Critique

Dans `ProviderDeletionRepository.deletionNodes`, quand la racine est un prestataire, il est ajouté une fois comme racine (`{ model: 'prestataire', where: { id } }`) puis une seconde fois dans la boucle sur les prestataires. Lors de la validation, le premier passage le fait passer en `REJETE`. Le second ne trouve plus de demande en attente et lève `DeletionNotPendingError` (409). Toute la transaction est alors annulée.

**Conséquence :** depuis l'interface, la suppression d'un prestataire ne peut jamais être validée. La demande, elle, fonctionne, car `requestDeletion` sur une ligne déjà en attente ne fait rien.

### S2 — Un enfant déjà supprimé bloque la validation du parent · Critique

Les extensions Prisma `query` ne s'appliquent qu'à la requête principale, **pas aux relations imbriquées**. Quand un module charge l'arbre (`select: { prestataires: … }`, `familleAgent: …`, `services: …`), il récupère donc aussi les enfants déjà `REJETE`. Il tente ensuite de les valider à nouveau, ce qui lève `DeletionNotPendingError`.

Cas concernés :
- un lieu ou une catégorie de prestataire dont un prestataire a déjà été supprimé ;
- un agent dont un conjoint ou un enfant a déjà été supprimé, ou dont une attestation l'a été ;
- une direction dont un service a déjà été supprimé.

**Conséquence :** ces parents ne peuvent plus jamais être supprimés.

### S3 — Ni permission, ni séparation des rôles · Critique

- Les contrôleurs métier ne déclarent ni `@RequiertPermissions` ni guard propre. Seul le guard global `MutationAuthGuard` s'applique, et il exige uniquement une session et un jeton CSRF.
- Les permissions `*.supprimer` du catalogue ne sont **vérifiées nulle part**.
- Le même utilisateur peut demander puis valider sa propre suppression. L'étape d'approbation ne protège donc de rien.
- Point lié, qui dépasse le soft delete : les routes `GET` des modules métier, y compris les listes `deletion-requests`, ne demandent **aucune authentification**.

### S4 — Les relations chargées contiennent des lignes supprimées · Majeur

Même cause que S2. Exemple vérifié : `lieu.findFirst({ select: { prestataires: … } })` renvoie aussi le prestataire `REJETE`. Toute réponse d'API qui inclut une relation (famille d'un agent, prestataires d'un lieu, services d'une direction, etc.) peut ainsi afficher des éléments supprimés.

### S5 — Impossible de recréer une ligne supprimée · Majeur

Les contraintes `@unique` (`Prestataire.nif`, `Prestataire.stat`, `Agent.matricule`, `Beneficiaire.idp`, `CategorieAgent.codeCategory`, etc.) portent sur toutes les lignes, y compris les supprimées. Recréer un prestataire avec le NIF d'un prestataire supprimé échoue en `P2002` (409 « existe déjà »), alors que l'utilisateur ne voit plus l'ancien.

### S6 — Rattachement à un parent supprimé · Majeur

On peut créer un prestataire dont `lieuID` pointe sur un lieu supprimé. La clé étrangère est respectée, mais pas la règle métier. Le même problème existe à la modification d'une clé étrangère.

### S7 — Le rejet d'un parent écrase les demandes des enfants · Majeur

Scénario vérifié :
1. une suppression est demandée pour le prestataire P2 seul ;
2. une suppression est demandée pour son lieu ;
3. la demande du lieu est rejetée.

Résultat : P2 revient à `null`, et sa demande à lui est perdue sans que personne ne l'ait traitée. L'arbre ne retient pas quelles lignes il a lui-même passées en attente.

### S8 — Des opérations qui « réussissent » sans rien faire · Majeur

`requestDeletion` et `rejectDeletion` utilisent `updateMany` et renvoient `{ count: 0 }` dans trois cas : la ligne n'existe pas, elle est déjà supprimée, ou elle n'est pas en attente. Les cas d'usage ignorent ce compteur, et l'API répond donc 2xx. Par exemple, demander la suppression de l'id 99999 « réussit ».

### S9 — Une ligne supprimée renvoie 410 au lieu d'« introuvable » · Mineur

`findFirst` et `findUnique` lèvent `EntityDeletedError` (410) dès que le filtre correspond à une ligne supprimée, au lieu de renvoyer `null`. Ce comportement surprend dans un contrôle du type « existe-t-il déjà un X avec ce code ? », qui lève une erreur au lieu de répondre « non ». En plus, le message est en anglais, alors que les autres messages de l'API sont en français.

### S10 — Les lignes en attente restent modifiables · À décider

C'est un choix de conception possible. Mais on peut modifier une ligne pendant qu'un validateur examine sa suppression, et l'interface n'indique nulle part qu'une demande est en cours. Il faut décider entre deux options : geler la ligne tant que la demande est en attente, ou afficher clairement son état.

### S11 — Nommage trompeur · Mineur

`REJETE` désigne une ligne **dont la suppression a été validée**. À la lecture, on comprend l'inverse, alors que `rejectDeletion` remet la ligne à `null`. Le journal, lui, nomme déjà cette opération `SUPPRESSION_APPROUVEE`.

### S12 — La cause de suppression n'est jamais renseignée · Mineur

La colonne `cause_suppression` a été ajoutée sur 15 tables (migration `20261201083329`, audit `docs/audits/01`), mais aucune route ne la reçoit et aucun écran ne l'affiche.

### S13 — Fichiers effacés à la validation · À décider

Les cartes et les conventions sont effacées du disque après la validation, en dehors de la transaction. La suppression est donc logique en base mais physique sur le disque, et une annulation future ne pourra pas récupérer les fichiers. Si l'effacement échoue, la base est quand même validée : il reste un fichier orphelin, ce qui est un moindre mal.

### S14 — Les parcours ne sont pas testés · Majeur

[soft-delete.extension.spec.ts](../../../test/infrastructure/prisma/soft-delete.extension.spec.ts) contient 3 tests, tous sur l'interdiction de la suppression physique, avec des faux objets. Aucun test ne couvre les arbres, les lectures ni les transitions de statut sur une vraie base. S1 et S2 auraient été détectés immédiatement.

### S15 — Frontend · Mineur

- Les 10 listes sont chargées avec `Promise.all` : si une seule route échoue, toute la page affiche une erreur.
- La page n'affiche ni l'auteur ni la date de la demande, alors que le journal les connaît. Elle n'affiche pas non plus la cause, ni ce que la validation va entraîner (« supprimera aussi 3 attestations »).
- Aucune saisie de motif n'est proposée au moment de la demande.

### Autres points de code

- `hardDeleteModelExtensions` est du code mort : le commentaire du fichier indique lui-même que l'`Object.assign` de `PrismaService` l'écarte, et que la vraie protection est dans `$allOperations`.
- Les arbres utilisent `any` et des noms de modèles en chaînes de caractères (`client[node.model][action]`) : une faute de frappe n'est détectée qu'à l'exécution.

---

## 4. Recommandations pour `feat/soft-delete`

Les lots sont classés par priorité. Chacun peut être mergé seul.

### Lot 1 — Corriger ce qui bloque (S1, S2, S14)
- **Dédoublonner les nœuds** dans `executeSoftDeletion` (clé `modèle + where`). Cela corrige S1 et protège tous les arbres.
- **Ne traiter que les enfants concernés** :
  - à la demande, ne prendre que les enfants actifs ;
  - à la validation et au rejet, ne prendre que les enfants `EN_ATTENTE`.

  Pour cela, filtrer les relations imbriquées sur `suppressionStatut` lors du chargement de l'arbre, ou plus simplement faire en sorte que `validateDeletion` sur un enfant déjà `REJETE` ne fasse rien au lieu de lever une erreur. Seule la **racine** doit exiger une demande en attente.
- **Écrire des tests sur PGlite** pour chaque arbre (demande, validation, rejet, enfant déjà supprimé). Le scénario du § 5 peut servir de base.

### Lot 2 — Sécuriser (S3)
- Exiger `<module>.supprimer` sur les routes `DELETE` et une permission distincte, par exemple `<module>.valider_suppression`, sur la validation et le rejet.
- Interdire à un utilisateur de valider sa propre demande. Il faut pour cela enregistrer l'auteur de la demande : une colonne `suppression_demandee_par`, ou une lecture dans le journal.
- Hors soft delete mais urgent : protéger les routes `GET` des modules métier.

### Lot 3 — Rendre le comportement fiable (S4 à S9)
- **S4 :** filtrer explicitement les relations imbriquées. Le plus simple est une constante partagée `ACTIF = { suppressionStatut: { not: 'REJETE' } }` à utiliser dans chaque `include` ou `select` de relation. Prisma ne permet pas de le faire automatiquement.
- **S5 :** remplacer les `@unique` concernés par des **index uniques partiels** `WHERE suppression_statut IS DISTINCT FROM 'rejete'`, en SQL dans une migration (Prisma ne sait pas les déclarer).
- **S6 :** à la création ou à la modification, vérifier que le parent référencé n'est pas supprimé, dans les cas d'usage ou avec un trigger.
- **S7 :** lors d'une demande en cascade, ne rejeter ensuite que les lignes passées en attente par cette demande. Il faut pour cela une clé de demande (`demande_suppression_id`) ou une table de demandes (voir lot 4).
- **S8 :** si `count === 0`, lever 404 (ligne absente) ou 409 (ligne déjà supprimée ou pas en attente).
- **S9 :** renvoyer `null` ou 404 plutôt que 410 dans les lectures, et traduire les messages en français.

### Lot 4 — Modèle et clarté (S10 à S13, S15)
- Renommer `REJETE` en `SUPPRIMEE` (migration de l'enum et des valeurs) pour que le code se lise correctement.
- Remplacer la colonne de statut seule par une **table de demandes de suppression** (`id`, cible, demandeur, date, motif, statut, validateur, date de décision). On obtient d'un coup la cause (S12), l'auteur (S3), le suivi des cascades (S7) et une liste unique pour le frontend (S15).
- Décider de S10 (geler ou non les lignes en attente) et de S13 (conserver les fichiers tant qu'un délai de rétention n'est pas écoulé).
- Frontend : une seule route `GET /deletion-requests`, un motif obligatoire à la demande, et l'affichage du demandeur, de la date et de l'impact de la cascade.

---

## 5. Comment les constats ont été vérifiés

Un test temporaire, non commité, a appliqué toutes les migrations sur PGlite et utilisé `installerExtensions` (exactement les mêmes extensions que `PrismaService`), ainsi que le vrai `ProviderDeletionRepository`. Résultats obtenus :

| Scénario | Action | Résultat |
|---|---|---|
| Z | Valider l'arbre d'un prestataire après la demande | `DeletionNotPendingError` (S1) |
| B | `lieu.findFirst({ select: { prestataires } })` après suppression de P1 | P1 renvoyé avec `REJETE` (S4) |
| D | `findUnique` / `findFirst` sur P1 supprimé | `EntityDeletedError` (S9) |
| C | Recréer un prestataire avec le NIF de P1 | `P2002` (S5) |
| E | Modifier P2 en attente | Modification acceptée (S10) |
| F | P2 demandé seul, puis lieu demandé puis rejeté | P2 revient à `null` (S7) |
| A | Valider l'arbre du lieu alors que P1 est déjà supprimé | `DeletionNotPendingError` (S2) |
| G | Créer un prestataire sur un lieu supprimé | Création acceptée (S6) |
| H | Valider sans demande préalable | `DeletionNotPendingError` (comportement correct) |
| I / J / K | Demander sur une ligne supprimée ou absente ; rejeter une ligne non en attente | `{ count: 0 }`, sans erreur (S8) |

Pour rejouer : reprendre la mise en place de [journalisation.prisma.spec.ts](../../../src/infrastructure/journalisation/journalisation.prisma.spec.ts) (migrations, `SET TIME ZONE 'UTC'`, `installerExtensions`), puis enchaîner les scénarios ci-dessus. C'est le point de départ proposé pour les tests du lot 1.

## 6. Circuit livré par la refonte

Les §§ 1 à 5 décrivent l'état **avant** la refonte. Le circuit livré remplace les routes de suppression propres à chaque module.

### Demandes de suppression

Une demande (`suppression.demandes_suppression`) porte :

- la racine demandée ;
- l'option « avec éléments dépendants » (vraie par défaut) ;
- un motif obligatoire ;
- le statut : `EN_ATTENTE`, `APPROUVEE`, `REJETEE` ou `ANNULEE` ;
- le demandeur, le décideur, les dates et le commentaire de rejet.

Chaque ligne entraînée est un élément de la demande (`elements_demande_suppression`), avec un rôle :

- `RACINE` : la ligne demandée ;
- `REGROUPEMENT` : `personne`, `structureOrganisationnelle` et `familleAgent`, qui suivent toujours leur membre ;
- `FILLE` : une ligne métier dépendante.

Un index unique partiel garantit qu'une ligne n'appartient qu'à une seule demande active.

### Graphe de cascade

Le graphe est défini à un seul endroit : `src/modules/suppression/domain/graphe-suppression.ts`.

- agent → conjoints, enfants, bénéficiaire → attestations ;
- lieu ou catégorie de prestataire → prestataires → attestations ;
- direction → services.

Pour une catégorie d'agent, un service, une agence ou une direction, les agents qui y sont rattachés sont détachés à l'approbation, pas supprimés.

Sans l'option « avec éléments dépendants », une demande est refusée (409) tant qu'il existe des éléments dépendants actifs.

### Règles

- **Lignes en attente** : elles sont cachées des listes. Une lecture ou une écriture directe répond 409 avec le numéro de la demande. Une ligne supprimée est simplement introuvable.
- **Parents** : on ne peut ni créer ni rattacher une ligne sous un parent en attente ou supprimé.
- **Décision unique** : approuver, rejeter ou annuler s'applique à toute la demande. Le demandeur ne peut pas décider sa propre demande ; seul lui peut l'annuler.
- **Demande périmée** : l'approbation est refusée si l'arbre a gagné des éléments dépendants depuis la demande.
- **Statut verrouillé** : seul le moteur de demandes écrit `suppressionStatut`. Toute autre écriture est refusée par l'extension.
- **Fichiers** : les fichiers stockés (attestations…) sont effacés après le commit de l'approbation.
- **Reprise** : les lignes déjà en attente avant la refonte sont devenues des demandes du compte système (migration `20261216110000`).

### API et permissions

| Route | Permission |
|---|---|
| `GET /deletion-requests/preview` | `suppression.creer` + `<module>.supprimer` de la ressource |
| `POST /deletion-requests` | `suppression.creer` + `<module>.supprimer` de la ressource |
| `GET /deletion-requests`, `GET /deletion-requests/:id` | `suppression.lire` (pas d'exception pour ses propres demandes) |
| `POST /deletion-requests/:id/approve` | `suppression.approuver` |
| `POST /deletion-requests/:id/reject` | `suppression.rejeter` |
| `POST /deletion-requests/:id/cancel` | `suppression.creer` |

- `<module>.supprimer` est déduit de la ressource visée par `src/modules/suppression/domain/permission-par-racine.ts` : `agents.supprimer` pour un agent, `familles_agents.supprimer` pour un conjoint ou un enfant, `prestataires.supprimer`, etc.
- La règle « le demandeur ne décide pas sa propre demande » est inchangée.
- **Reprise des droits** : le seed a accordé les nouveaux codes aux rôles qui avaient les anciens (`suppression.creer` à ceux qui avaient `suppression.demander` ; `suppression.lire` à ceux qui avaient `suppression.demander` ou `suppression.approuver` ; `suppression.rejeter` à ceux qui avaient `suppression.approuver`). Le rôle ADMIN a toutes les permissions.
- **Frontend** : « Demander la suppression » est grisé sans `<module>.supprimer` et `suppression.creer` ; « Approuver » et « Rejeter » suivent chacun leur permission ; la page est réservée à `suppression.lire`.

### Frontend

- **Boîte de dialogue commune** : elle est utilisée par les agents, la famille, les prestataires, les référentiels et les attestations. Elle affiche l'arbre des lignes entraînées, l'option « avec éléments dépendants » et le motif.
- **Page « Demandes de suppression »** : filtre par statut, arbre de chaque demande, approbation, ou rejet avec un commentaire facultatif, annulation de sa propre demande.
- **Mode mock** : supprimé le 17/12/2026 (`d76fcb0`, memoire-fd). Le frontend n'utilise plus que l'API.

## 7. État des constats

| # | État | Détail |
|---|---|---|
| S1, S2 | Corrigé | Arbre dédoublonné, lignes déjà supprimées ignorées |
| S3 | Corrigé | Permissions distinctes, demandeur ≠ décideur ; depuis le 17/12, `<module>.supprimer` exigé et lectures protégées par `suppression.lire` |
| S4 | Corrigé | Voir ci-dessous |
| S5 | Corrigé en partie | Voir ci-dessous |
| S6 | Corrigé | Contrôle des parents à la création et à la modification |
| S7 | Corrigé | Une ligne n'appartient qu'à une demande ; le rejet ne touche que ses éléments |
| S8 | Corrigé | 404 pour une ligne absente, 409 pour une ligne déjà en demande ou une demande déjà traitée |
| S9 | Corrigé | Une ligne supprimée est introuvable (404 ou `null`), plus de 410 |
| S10 | Décidé | Les lignes en attente sont gelées (409) |
| S11 | Ouvert | La valeur `REJETE` signifie toujours « supprimée » en base. Le renommage demande une migration d'enum. |
| S12 | Remplacé | Le motif est porté par la demande ; `cause_suppression` n'est plus utilisée |
| S13 | Décidé | Les fichiers sont effacés après l'approbation, sans délai de rétention |
| S14 | Corrigé | 32 tests sur PGlite pour le circuit de suppression |
| S15 | Corrigé | Une seule API, avec motif, demandeur, arbre et décision |

### Détail de S4 et S5

**S4 (relations chargées)** : corrigé dans l'extension, sans filtre à poser à la main. Une relation « to-many » reçue avec des arguments de liste (`where`, `take`, `orderBy`…) est filtrée en SQL, ce qui garde la pagination exacte. Toute autre relation est nettoyée après la requête : la ligne cachée sort de la liste, ou la relation simple devient `null`. Restent hors de portée les filtres de relation dans un `where` (`some`, `every`, `none`) et les compteurs `_count`, qui comptent encore les lignes cachées.

**S5 (unicité)** : `prestataires.nif` et `prestataires.stat` sont désormais uniques parmi les lignes non supprimées (index partiels). Une ligne en attente garde ses numéros, puisque la demande peut encore être rejetée.

Les autres identifiants restent uniques sur toutes les lignes, par décision :

- `agents.matricule`, `beneficiaires.idp` et `categories_agents.code_category` sont la cible de clés étrangères, et un index partiel ne peut pas porter une clé étrangère.
- Un matricule ou un IDP reste attaché à l'historique de la personne et ne doit pas être réattribué.

Les codes d'agence, de direction et de service sont des clés primaires. Permettre de les réutiliser demanderait des clés techniques, ce qui serait une refonte à part.

## 8. Mises à jour de la campagne de corrections (22–23/12/2026)

- **Refus métier en 409 (D19, D20, C4)** : une demande déjà traitée, ou une ligne qui a déjà une demande en attente, renvoie 409 avec un message en français, et non plus une erreur 500.
- **Ligne encore utilisée (D21)** : le graphe de cascade (`graphe-suppression.ts`) peut déclarer des `fillesBloquantes`. Pour un `lieu`, les prestataires qui y sont rattachés bloquent la suppression : `construireArbre` lève `EncoreUtiliseError` (409, « encore utilisé par … ») au lieu de supprimer en cascade. Les tests de cascade utilisent désormais `categoriePrestataire`, et deux tests couvrent D21.
