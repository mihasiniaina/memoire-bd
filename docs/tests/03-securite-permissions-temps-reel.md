# 03 — Sécurité, permissions et temps réel (21/12/2026)

## Authentification et session

| # | Statut | Constat |
|---|---|---|
| S1 | OK | Sans cookie de session, toutes les routes métier répondent 401 (`/agents`, `/attestations`, `/journal`, `/utilisateurs`, `/notifications/flux`…). |
| S2 | OK | Protection CSRF active : une requête POST sans `X-CSRF-Token` → 403. |
| S3 | OK | CORS limité à `http://localhost:5173`, avec cookies autorisés. Une autre origine ne reçoit pas cet en-tête. |
| S4 | OK | Les fichiers stockés (cartes, PDF) ne sont pas accessibles par une URL directe (404). |
| S6 | Moyen | Après 30 min d'inactivité, la session expire bien côté serveur (401), mais l'interface ne le signale pas. La page continue d'afficher des données périmées et les boutons restent actifs. Il faut naviguer ou recharger pour être redirigé vers Keycloak. Les actions tentées entre-temps échouent sans explication claire. Suggestions : un avertissement avant l'expiration et une redirection automatique dès le premier 401. |
| S7 | OK | Une fois la page rechargée, la redirection vers la page de connexion Keycloak (thème CEM) fonctionne, avec PKCE et `state`. |
| S5 | Moyen | `/docs` et `/docs-json` (Swagger) sont publics, sans authentification. À désactiver ou à protéger en production. |

## Permissions

| # | Statut | Constat |
|---|---|---|
| P1 | OK | 3 gardes globaux : session, mutation/CSRF, permissions. Chaque contrôleur métier déclare `@RequiertPermissions`. |
| P2 | Mineur | Les lectures des structures organisationnelles (`GET agencies`, `directions`, `services`) ne demandent aucune permission : n'importe quel utilisateur connecté peut les lire. C'est acceptable pour des référentiels, mais il faut que ce soit un choix assumé. |
| P3 | Mineur | La variable `PERMISSIONS_ROLES_ACTIVES` figure dans `.env.example` (et vaut `false` dans le conteneur), mais aucun code de `src/` ne la lit. Elle donne l'impression qu'on peut désactiver les permissions alors que ce n'est pas le cas. |
| P4 | **Critique** (voir D1) | Le contrôle des **transitions d'état** n'existe que dans l'interface : un utilisateur qui a la permission de valider peut annuler une validation via l'API. |
| P5 | OK | Module rôles et groupes : un code mal formé → 400 (message en français), un doublon → 409, une permission inconnue → 400. |
| P6 | Mineur | Les invitations n'acceptent que des adresses **Gmail** (« doit être un compte Gmail valide »). Cela bloquera les adresses professionnelles. |
| P7 | Mineur | `GET /invitations` expose le `keycloakId` et le texte brut de l'erreur Keycloak (« Opération Keycloak Admin refusée (500) »). La première invitation a d'ailleurs échoué côté Keycloak. |
| P8 | OK | Test du cycle de vie sur un rôle et un groupe jetables. Attribuer des permissions → 200. Supprimer un rôle encore rattaché à un groupe → **409** avec un message clair. Supprimer le groupe → 204, puis le rôle → 204. Une seconde suppression → 404. |
| P9 | Mineur | `PUT /groupes/{id}/roles` attend les **codes** des rôles, alors que les autres routes utilisent leurs `id`. Envoyer `[5]` → 400. Cette incohérence est un piège pour qui intègre l'API. |
| U1 | OK | Création d'un compte avec une adresse déjà prise → 409, y compris quand seule la casse change (`RichartsMihasiniana@Gmail.com`). |
| U2 | **Majeur** | **L'e-mail d'invitation ne part jamais** : « Opération Keycloak Admin refusée (500) », comme pour l'invitation n° 1 de Diary. Le compte est quand même créé (actif, avec une identité Keycloak), mais personne ne peut l'utiliser. Cause probable : l'envoi d'e-mails (SMTP) n'est pas configuré dans le realm Keycloak, ou le client admin n'a pas les droits nécessaires. |
| U3 | Majeur | Création lente : **7 s** pour `POST /utilisateurs`. Le renvoi d'invitation prend 4 s et finit en 502. L'appel à Keycloak semble se terminer par un délai dépassé au lieu d'échouer immédiatement. |
| U4 | Moyen | On peut attribuer le rôle **ADMIN** à un compte **désactivé** (200), et il le garde à la réactivation. On peut aussi donner ADMIN à un compte dont l'invitation a échoué. |
| U5 | Moyen | Annuler l'invitation laisse le compte **actif** dans l'application et dans Keycloak : il reste un compte orphelin qu'il faut désactiver à la main. |
| U6 | Mineur | Désactiver, réactiver ou annuler une seconde fois renvoie 200 avec le même message (« a été désactivé »). L'opération ne fait rien en double, mais le message laisse croire qu'une action a eu lieu. |
| U7 | Mineur | Nom vide : le message d'erreur est **affiché deux fois** (« Le nom ne peut pas être vide. » ×2). |
| U8 | OK | Rôle inconnu → 400, utilisateur inexistant → 404, renvoi d'une invitation annulée → 409. Tous ces messages sont en français. |
| — | Nettoyage | Le compte de test « QA Jetable » (id 3, `richartsmihasiniana+qa@gmail.com`) a été **laissé désactivé et sans rôle**, avec son invitation annulée. Le compte Diary n'a pas été touché. |
| — | Non testé | Le refus 403 pour un utilisateur sans permission. Les deux comptes actifs sont Administrateur, et je ne me suis pas connecté avec un autre compte. |
| — | Non testé, bloqué | Se désactiver soi-même, retirer ses propres rôles, supprimer le rôle Administrateur, réactiver `SYSTEME`. Le mode automatique a bloqué ces tests parce qu'ils risquent de verrouiller le compte de test. Ils sont à faire avec votre accord, ou sur un compte jetable. |

## Notifications temps réel (SSE)

| # | Statut | Constat |
|---|---|---|
| N1 | OK | `GET /notifications/flux` ouvre bien un flux SSE avec la session (200). |
| N2 | Comportement voulu | L'auteur d'une action est exclu des destinataires (`notification.service.ts:71`). Après la création d'une PEC par l'administrateur, aucun événement n'est reçu et le compteur reste à 0. |
| N3 | Mineur | Au chargement de l'application, `/notifications?taille=20` et `/notifications/compteur` sont appelés deux fois. |
| — | Non testé | La réception en direct par un second utilisateur, la reconnexion après une coupure de RabbitMQ, le marquage comme lu. Il faut deux sessions ouvertes en même temps. |

## Recommandations prioritaires

1. Mettre en place une machine à états côté serveur pour les PEC : `EN_ATTENTE` → `VALIDEE` ou `REFUSEE`, puis plus aucune transition (D1, D2).
2. Ajouter un filtre d'exceptions qui traduit les erreurs métier en 403, 404 ou 409 (D19, D20).
3. Corriger l'aperçu des PEC (D3).
4. Valider les dates (date réelle, bornes) et les libellés (suppression des espaces, longueur maximale, unicité) côté API (D4, D5, D11, D14 à D16).
