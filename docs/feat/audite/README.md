# Fonctionnalité « audite » : récapitulatif des modifications

Ce dossier résume tout ce qui a été livré pour la traçabilité : qui a fait quoi, quand, et sur quelle donnée.
La fonctionnalité repose sur trois niveaux :

1. **Colonnes d'audit** sur chaque table (`created_at/by`, `updated_at/by`), remplies automatiquement.
2. **Journal en base** : chaque écriture est copiée par un trigger PostgreSQL dans `journalisation.journal_actions`.
3. **Consultation** : un module `journal` qui affiche ce journal en clair et l'exporte en PDF.

> **Mise à jour du 20/12/2026** : depuis la deuxième phase de l'authentification (`docs/feat/authentification/README.md`, § 5), toutes les routes exigent une session par défaut, et la page Journal du frontend est branchée et protégée par `journal.lire`. Les passages concernés ci-dessous sont mis à jour.

## Commits, dans l'ordre

| Commit | Branche | Objet |
|---|---|---|
| `b4ce6ce` | feat/audite | Schéma Prisma d'audit et migrations |
| `0435b24` | feat/audite | Acteurs des mutations via nestjs-cls |
| `3b51713` | feat/audite | Tests de l'extension d'audit et du contexte CLS |
| `db3a33c` | feat/audite | Documentation (docs/audits 09 à 13) |
| `07e9c72` | feat/audite | Documentation du BFF (reprise dans `docs/feat/authentification`) |
| `db84e10` | feat/journalisation | Correction du refus de suppression |
| `0831873` | feat/journalisation | Schéma `journalisation` et triggers PostgreSQL |
| `5e081b1` | feat/journalisation | Libellés d'action métier et acteurs |
| `4e7f39c` | feat/journalisation | Consultation lisible du journal et export PDF |

Les commits d'authentification précédents (`1fbd735`, `fd17d7d`, `0d24b29`) sont un prérequis : l'acteur d'une mutation vient du jeton vérifié.

---

### `b4ce6ce` feat(audit): add Prisma audit schema and migrations

- Ajout de `created_at`, `created_by`, `updated_at`, `updated_by` sur les modèles métier (personnel, prise en charge, identifiant, sécurité, utilisateur).
- Relations vers `utilisateur` pour les acteurs. L'utilisateur technique **SYSTEME (id 0)** sert d'acteur par défaut.
- Quatre migrations SQL, dont la reprise des lignes existantes.
- `docs/audits/taches-restantes-tracabilite.md` : liste de ce qui restait à faire.

### `0435b24` feat(audit): track mutation actors via nestjs-cls

- `nestjs-cls` garde l'utilisateur de la requête dans un contexte propre à la requête.
- `AuditActorMiddleware` place l'identifiant de l'utilisateur dans ce contexte, `AuditContextService` le lit.
- `audit.extension.ts` (extension Prisma) remplit `created_by`/`updated_by` sur `create`, `update`, `upsert`, `*Many`, sans que les repositories aient à s'en occuper.
- `MutationAuthGuard` : une requête qui écrit (POST, PUT, PATCH, DELETE) doit être authentifiée.
- Repositories `conjoint`/`enfant` et `invitations.service` adaptés.

### `3b51713` test(audit): version audit extension and CLS context tests

- `src/infrastructure/audit/audit.extension.spec.ts`. Le test était dans `/test`, qui est ignoré par git. Il a été déplacé pour être versionné.

### `db3a33c` et `07e9c72`, documentation

- `docs/audits/09` à `13` : vérification des jetons, middleware de rafraîchissement, stabilisation des tests JWKS, acteurs des mutations et impacts côté frontend.
- `docs/feat/authentification/README.md` : le rôle du BFF et le trajet d'une requête (§ 4).

### `db84e10` fix(soft-delete): only reject pending deletion requests

- `rejectDeletion` ne remet plus `suppressionStatut` à `null` que pour les demandes **en attente** (`EN_ATTENTE`). Avant ce correctif, il pouvait annuler une décision déjà prise.
- Ce correctif était nécessaire pour que l'opération `SUPPRESSION_REFUSEE` du journal ait un sens précis.

### `0831873` feat(journalisation): add journal schema and PostgreSQL audit triggers

- Nouveau schéma Prisma `journalisation`, enum `OperationJournal` : `CREATION`, `MODIFICATION`, `DEMANDE_SUPPRESSION`, `SUPPRESSION_APPROUVEE`, `SUPPRESSION_REFUSEE`, `SUPPRESSION_PHYSIQUE`. Il n'y a pas de restauration, par décision.
- Table `journal_actions` : date, `schema_cible`, `table_cible`, `identifiant_ligne` (texte, clés composées jointes par `:`), opération, `action_metier`, anciennes et nouvelles valeurs (jsonb), champs modifiés, `transaction_id`, utilisateur (relation `Restrict`). Il s'agit d'une table simple, sans partitionnement.
- Fonction `journalisation.tracer()` (`SECURITY DEFINER`) déclenchée par des triggers `AFTER ROW` sur 19 tables :
  - une modification qui ne touche que `updated_at`/`updated_by` n'est pas journalisée ;
  - un changement de `suppressionStatut` est classé comme demande, approbation ou refus de suppression ;
  - l'acteur est `updated_by`, sinon `journal.acteur`, sinon 0 (SYSTEME).
- `journalisation.activer(table)` et `desactiver(table)` pour brancher une nouvelle table.
- Le journal n'accepte que des ajouts : `UPDATE`, `DELETE` et `TRUNCATE` sont refusés.
- 13 tests sur PGlite (PostgreSQL 17 en mémoire) qui rejouent toutes les migrations.

### `5e081b1` feat(journalisation): record business action labels and actors

- Décorateur `@ActionMetier('Création d’un agent')`. Il sert aussi de résumé Swagger. Il est posé sur 59 routes métier. Les routes de sécurité et d'utilisateur réutilisent leur `@ApiOperation`.
- `ActionMetierInterceptor` range le libellé dans le contexte CLS.
- `journal.extension.ts` : chaque écriture Prisma est précédée de `set_config('journal.action' | 'journal.acteur', …, true)` dans la même transaction. Les `$transaction` interactives et en lot sont enveloppées pour ne le faire qu'une fois.
- `installerExtensions()` dans `prisma.service.ts` fixe l'ordre des extensions : journal, puis audit, puis soft-delete.
- 7 tests de bout en bout (Prisma, extensions et PGlite).

### `4e7f39c` feat(journal): add readable journal consultation and PDF export

- `GET /journal?du=AAAA-MM&au=AAAA-MM&page&taille` et `GET /journal/pdf?du&au`. La période couvre au plus 12 mois, et `du` peut être égal à `au`. Les bornes sont calculées à l'heure de Madagascar (`+03:00`).
- Les entrées sont regroupées par transaction, avec le libellé métier, l'auteur, la date et le détail champ par champ. Les libellés sont en français et **aucun identifiant technique n'est affiché** : les clés étrangères sont remplacées par la désignation de la ligne liée.
- Le PDF (Handlebars et Puppeteer) comporte un logo et un pied de page numéroté. L'export est limité à 2000 actions.
- Permission `journal.lire`, contrôlée par `PermissionsGuard`. La session est exigée par le `SessionAuthGuard` global (`80f3170`) : il n'est plus déclaré sur le contrôleur.
- Tests PGlite, dont la lecture des dates sans décalage horaire.

## Points d'attention

- **Migrations non appliquées** sur une vraie base : à lancer avec `prisma migrate deploy`.
- **Tests** : PGlite fonctionne en `SET TIME ZONE 'UTC'`, car l'adaptateur de test ignore le décalage horaire. La production utilise `PrismaPg` et n'est pas concernée.
- Sous Windows, lancez `vitest` depuis `C:\…` (C majuscule). Avec un chemin `c:\…`, un test du soft-delete échoue de façon aléatoire, à cause de l'environnement et non du code.
- **Frontend** : la page « Journal des actions » (`memoire-fd`, `2a80bd9`) consulte `/journal` et télécharge le PDF. Le routeur la réserve aux utilisateurs qui ont `journal.lire` ; sans elle, l'entrée du menu est grisée. Le rôle ADMIN reçoit `journal.lire` par migration (`07de455`) et par le seed ; les autres rôles l'obtiennent depuis l'écran des rôles.
- Pour journaliser une nouvelle table, ajoutez une migration avec `SELECT journalisation.activer('schema.table');`, puis son libellé dans `journal-libelles.ts`.

## Mises à jour de la campagne de corrections (22–23/12/2026)

- **Export PDF du journal (J1)** : le PDF d'un mois, qui pesait 8,7 Mo et prenait 11 s, a été allégé.
- **Restent à faire** :
  - B9 et J3 : `GET /journal` ignore encore le paramètre `recherche`, et aucun comptage par type d'action n'est fourni ;
  - B10 : une validation est journalisée comme « Modification », et une création produit deux lignes.
