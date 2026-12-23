# Fonctionnalité « notification » : récapitulatif des modifications

Ce dossier décrit le système de notifications en temps réel :

- chaque mutation (création, modification, demande ou décision de suppression, demande ou décision d'attestation, suppression) produit une notification ;
- les notifications sont enregistrées en base, avec un statut lu / non lu par destinataire ;
- elles transitent par RabbitMQ jusqu'à un service temps réel qui les pousse au navigateur en SSE ;
- côté frontend, une cloche, un panneau et la mise en avant de l'élément concerné au clic.

> **Mise à jour du 20/12/2026** : la page `/notifications` a été retirée du frontend lors de la fusion du 17/12 ; la cloche et son panneau restent le point d'entrée. Les toasts s'affichent désormais dans une zone unique de la coquille de l'application (`53ec9f4`). Voir § 6 et § 9.

## 1. Commits, dans l'ordre

| Commit | Dépôt | Date | Objet |
|---|---|---|---|
| `4b9bb40` | bd | 16/12/2026 | Service RabbitMQ dans le devcontainer |
| `a4570ac` | bd | 16/12/2026 | Tables `Notification` et `NotificationDestinataire`, permissions de notification |
| `dd54e55` | bd | 16/12/2026 | Première version : enregistrement depuis les routes annotées (intercepteur) |
| `3d8d7ed` | bd | 16/12/2026 | Refonte : enregistrement depuis les use cases, relais vers RabbitMQ (outbox) |
| `d945c8f` | bd | 16/12/2026 | Service temps réel SSE, déployable séparément |
| `f411724` | bd | 16/12/2026 | Routes REST : liste, compteur, marquage lu |
| `f9c9d71` | bd | 16/12/2026 | Purge quotidienne (lues après 15 j, non lues après 45 j) |
| `a656120` | bd | 16/12/2026 | Branchement de toutes les mutations sur leur transaction |
| `79891c5` | fd | 16/12/2026 | Cloche, panneau, page et mise en avant de la ligne |
| `01f1499` | fd | 16/12/2026 | Chargement différé de la page des notifications |
| `46d5e26` | fd | 16/12/2026 | Tests du store et des cibles de clic (Vitest) |

L'acteur d'une notification vient du contexte d'audit (`docs/feat/audite`), lui-même alimenté par la session (`docs/feat/authentification`).

---

## 2. Architecture

```
 Navigateur ──HTTP──▶ API (use case)
                        │  $transaction
                        │   ├─ mutation métier
                        │   └─ INSERT Notification + destinataires   (même transaction)
                        │  COMMIT
                        ▼
                  Relais (outbox) ──publish──▶ RabbitMQ, échange fanout « notifications »
                                                   │            │
                                     file exclusive │            │ file exclusive
                                                   ▼            ▼
                                     Service temps réel #1   #2 …  (filtre par destinataire)
                                                   │
 Navigateur ◀────────── SSE  GET /notifications/flux
```

### 2.1 Pourquoi enregistrer dans le use case, et non dans un intercepteur

La première version (`dd54e55`) notifiait depuis un intercepteur HTTP, après la réponse du contrôleur. Une mutation pouvait alors être validée en base sans que sa notification le soit, ou l'inverse. Depuis `3d8d7ed`, chaque use case appelle `NotificationService.enregistrer(evenement, tx)` **dans sa propre transaction** : la donnée et sa notification sont validées ou annulées ensemble. Les décorateurs `@Notifier(type)` et `@SansNotification()` restent sur les routes, mais ils ne servent plus qu'à documenter la route et à vérifier (test `notification-routes.spec.ts`) qu'aucune route de mutation n'a été oubliée.

### 2.2 Outbox transactionnelle

La ligne `Notification` sert d'outbox : `publieeLe` est vide tant qu'elle n'est pas passée dans RabbitMQ.

- **Chemin rapide** : `executerEtNotifier()` déclenche le relais juste après le `COMMIT`.
- **Filet de sécurité** : le relais tourne aussi toutes les `NOTIFICATION_RELAIS_INTERVALLE_MS` (3 s). Si RabbitMQ était indisponible, les notifications partent dès son retour.
- Le relais lit par lots de 100 avec `FOR UPDATE SKIP LOCKED` : plusieurs instances de l'API ne publient jamais la même ligne en même temps.
- Il publie sur un canal à confirmations avec des messages persistants, et ne renseigne `publieeLe` qu'après l'accusé de RabbitMQ.

La livraison est donc **au moins une fois**. Les doublons possibles sont écartés par l'identifiant, côté service temps réel comme côté navigateur.

### 2.3 Service temps réel

`NotificationTempsReelModule` peut tourner :

- **dans l'API** (`NOTIFICATION_TEMPS_REEL_INTEGRE=true`, par défaut en développement) ;
- **seul** (`npm run start:notifications`, port `NOTIFICATION_PORT`, 3002 par défaut), en autant d'instances que nécessaire.

Chaque instance déclare sa propre file exclusive, liée à l'échange fanout : toutes reçoivent tous les messages et ne transmettent à chaque connexion SSE que ceux dont l'utilisateur est destinataire. Si RabbitMQ tombe, le consommateur se reconnecte avec un délai croissant (jusqu'à 30 s).

Le flux SSE (`GET /notifications/flux`) :

- exige une session valide ; il revérifie la session toutes les 60 s sans la prolonger, et ferme le flux si elle a expiré ;
- envoie un `ping` toutes les 25 s pour que les proxys ne coupent pas la connexion ;
- rejoue les notifications manquées (au plus 200) à partir de l'en-tête `Last-Event-ID` que le navigateur renvoie à la reconnexion ;
- désactive la mise en tampon des proxys (`X-Accel-Buffering: no`).

### 2.4 Pourquoi SSE plutôt que WebSocket

Le flux ne va que du serveur vers le navigateur : les actions de l'utilisateur (marquer lu) passent par l'API REST. SSE suffit, utilise le cookie de session sans mécanisme supplémentaire, se reconnecte seul et reprend grâce à `Last-Event-ID`.

---

## 3. Modèle de données (schéma `notification`)

**`Notification`** : un événement.

| Champ | Rôle |
|---|---|
| `type` | Type du registre, par exemple `AGENT_MODIFIE` ou `SUPPRESSION_DEMANDEE` |
| `action` | Famille d'action : `CREATION`, `MODIFICATION`, `DEMANDE_SUPPRESSION`, `SUPPRESSION_APPROUVEE/REJETEE/ANNULEE`, `DEMANDE_ATTESTATION`, `DECISION_ATTESTATION`, `SUPPRESSION`. Le frontend en tire l'icône |
| `categorie` | `CIBLEE` (destinataires nommés) ou `PERMISSION` (titulaires d'une permission) |
| `permissionCible` | Permission dont les titulaires sont destinataires (catégorie `PERMISSION`) |
| `ressourceType`, `ressourceId` | Élément concerné, utilisé pour construire le lien |
| `cliquable` | Faux si l'élément n'existe plus (suppression approuvée, rôle supprimé…) |
| `titre`, `message` | Texte rendu à l'écriture, à partir des gabarits du registre |
| `payload` | Données libres : `champsModifies`, `niveau`, `membreId`, `commentaire`… |
| `acteurId` | Auteur de l'action (mis à `NULL` si le compte est supprimé) |
| `publieeLe`, `tentatives` | État de l'outbox |

**`NotificationDestinataire`** : une ligne par destinataire, avec `statut` (`NON_LUE` / `LUE`) et `lueLe`. Les destinataires sont calculés **à l'écriture** : ce sont les utilisateurs actifs qui détiennent la permission par un rôle direct ou par un groupe, à l'exception de l'auteur. Si un rôle change ensuite, les notifications déjà reçues ne bougent pas.

Deux tables plutôt qu'une : le texte d'une notification envoyée à 30 personnes n'est stocké qu'une fois, et le statut de lecture reste propre à chacun.

---

## 4. Registre des types

`src/modules/notification/notification.registry.ts` décrit chaque type : action, catégorie, permission ciblée, gabarits Handlebars du titre et du message, et s'il est cliquable. La fonction `crud()` génère les paires `*_CREE` / `*_MODIFIE` des référentiels.

| Destinataires | Types |
|---|---|
| Permission `notifications.personnel` | agents, familles, catégories d'agents |
| `notifications.prise_en_charge` | bénéficiaires, attestations demandées ou modifiées |
| `notifications.prestataires` | prestataires, catégories de prestataires |
| `notifications.referentiels` | lieux, structures |
| `notifications.securite` | rôles, groupes, utilisateurs, invitations |
| `suppression.approuver` | demande de suppression, demande annulée |
| Ciblé (demandeur) | suppression approuvée ou rejetée, attestation validée ou refusée |

Les cinq permissions `notifications.*` sont accordées au rôle ADMIN par migration. Les autres rôles les reçoivent depuis l'écran des rôles.

---

## 5. Lecture et purge

| Route | Effet |
|---|---|
| `GET /notifications?statut=&curseur=&taille=` | Liste paginée par curseur (identifiant décroissant) |
| `GET /notifications/compteur` | Nombre de non lues |
| `PATCH /notifications/:id/lue` | Marque lue au clic (idempotent, 404 si l'utilisateur n'est pas destinataire) |
| `PATCH /notifications/lues-a-l-ouverture` `{ ids }` | À l'ouverture du panneau, marque lues les non cliquables parmi celles affichées |
| `GET /notifications/flux` | Flux SSE |

Règle de lecture : une notification cliquable devient lue quand on clique dessus, une non cliquable quand on ouvre le panneau. Il n'y a pas de bouton « tout marquer comme lu ».

La purge tourne chaque nuit à 3 h 30. Elle supprime les lignes lues depuis plus de `NOTIFICATION_RETENTION_LUES_JOURS` (15), les non lues créées depuis plus de `NOTIFICATION_RETENTION_NON_LUES_JOURS` (45), puis les notifications publiées qui n'ont plus aucun destinataire. Un verrou consultatif PostgreSQL garantit qu'une seule instance la fait.

---

## 6. Frontend (`memoire-fd/src/features/notifications`)

- **`notificationsStore`** : un store hors de React, lu par `useSyncExternalStore`, partagé par la cloche, le panneau et la page. Il écarte les doublons, trie par identifiant numérique et marque lu immédiatement, en revenant en arrière si le serveur refuse.
- **`notificationsApi`** : les appels REST et `EventSource` avec `withCredentials`. À chaque reconnexion du flux, le store est rechargé.
- **`NotificationsProvider`** : ouvre le flux tant que l'utilisateur est connecté et affiche un toast à chaque nouvelle notification.
- **`NotificationBell`** : le badge et un panneau des 8 dernières notifications.
- **`NotificationsPage`** (`/notifications`, filtre toutes / non lues) : **retirée** lors de la fusion du 17/12. Le store et l'API de pagination restent en place si on veut la rétablir.
- **Toasts** : `NotificationsProvider` publie par `notify()`. Depuis `53ec9f4`, une seule zone `ToastViewport` est montée, dans la coquille des pages protégées (`AppShell`). Avant, chaque page montait la sienne, et un toast émis pendant un changement de page pouvait être perdu.
- **`notificationTarget`** : traduit une notification en lien, par exemple `/agents?cible=agent&focus=A1&champs=nom,prenom` ou `/referentiels?…&onglet=structure&niveau=direction`. Renvoie `null` s'il n'y a rien à ouvrir.
- **`useNotificationFocus` + `DataTable`** : la page cible lit `cible`/`focus`, va à la page du tableau qui contient la ligne, la fait défiler à l'écran, puis la surligne avec ses champs modifiés pendant 4 s. Les paramètres sont ensuite retirés de l'URL, pour qu'un rechargement ne rejoue pas la mise en avant. Si la ligne est introuvable, un toast le signale.

TanStack Query est installé, mais les pages utilisent `useAsyncLoader`. Un store dédié remplace donc le « cache Query » prévu au départ.

---

## 7. Configuration

| Variable | Défaut | Rôle |
|---|---|---|
| `RABBITMQ_URL` | `amqp://fmcem:fmcem@localhost:5672` | Courtier |
| `NOTIFICATION_RELAIS_INTERVALLE_MS` | 3000 | Période du filet de sécurité de l'outbox |
| `NOTIFICATION_TEMPS_REEL_INTEGRE` | `true` | Service SSE intégré à l'API |
| `NOTIFICATION_PORT` | 3002 | Port du service SSE autonome |
| `NOTIFICATION_RETENTION_LUES_JOURS` | 15 | Purge des lues |
| `NOTIFICATION_RETENTION_NON_LUES_JOURS` | 45 | Purge des non lues |

En développement, RabbitMQ tourne dans le devcontainer (`rabbitmq:4-management-alpine`, console sur `127.0.0.1:15672`). Keycloak, lancé à part, se relie au réseau par `docker network connect frais-medicaux-cem-backend_devcontainer_app-network keycloak-dev`.

---

## 8. Tests

| Fichier | Ce qu'il vérifie |
|---|---|
| `notification.service.spec.ts` | Résolution des destinataires, exclusion de l'auteur, rendu des gabarits, `cliquable` |
| `notification-relais.service.spec.ts` | Publication par lots, `publieeLe` seulement après confirmation, relance unique |
| `notification-routes.spec.ts` | Toute route de mutation porte `@Notifier` ou `@SansNotification` |
| `notification.integration.spec.ts` | Sur PGlite avec toutes les migrations : destinataires par rôle et par groupe, ciblage, curseur, clic, panneau, relais, annulation de transaction, purge |
| `flux-notifications.service.spec.ts` | Filtrage par destinataire, rattrapage `Last-Event-ID` |
| `demande-suppression.service.spec.ts` | Notifications des demandes et des décisions |
| fd `notificationsStore.test.ts` | Chargement, doublons, tri, lecture optimiste avec retour arrière, panneau, pagination |
| fd `notificationTarget.test.ts` | Liens produits pour chaque type de ressource |

Résultat au 16/12/2026 : backend 119 tests (14 fichiers), frontend 11 tests (2 fichiers), tous verts.
Au 19/12/2026, après la fusion de l'authentification : backend 141 tests, frontend 43 tests, tous verts.

---

## 9. Limites connues et restes à faire

- Aucun test de bout en bout dans un navigateur n'a encore été fait (mutation → toast → clic → ligne surlignée).
- La page `/notifications` est à rétablir si l'historique complet doit rester consultable (le panneau n'affiche que les 8 dernières). Elle devra être déclarée dans `src/app/pages.config.tsx`, comme les autres pages.
- Les noms de `champsModifies` doivent correspondre aux clés de colonnes de `DataTable`. Sinon, la ligne est bien surlignée, mais pas les champs.
- Le relais écrit une erreur toutes les 3 s quand la base est injoignable. Il faudrait espacer ce journal.
- Le service SSE autonome charge `AuthModule` en entier et expose donc aussi les routes `/auth`. Un module limité à la lecture de session suffirait.
- Le frontend installe ses dépendances avec `--legacy-peer-deps`, à cause d'un conflit qui existait déjà entre `openapi-typescript` (TS 5) et TypeScript 6.

## 10. Mises à jour de la campagne de corrections (22–23/12/2026)

Aucune modification du module. Côté front, la liste et le compteur sont appelés deux fois au chargement (P1, N3), probablement à cause du `StrictMode` de React en développement. C'est à vérifier sur un build de production.
