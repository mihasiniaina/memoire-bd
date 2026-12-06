# Audit — API RBAC, groupes, invitations et configuration Keycloak

**Commit associé :** `feat(securite): exposer les rôles, groupes et invitations`
**Date :** 6 décembre 2026
**Périmètre :** `src/modules/securite/` (hors `authorization/` et catalogue, commit 3), seed, script Keycloak
**Statut :** prêt à être commité

---

## 1. Objectif

Exposer une administration complète du RBAC côté backend :

- gestion des **rôles** et de leurs permissions ;
- gestion des **groupes** métier et de leurs rôles/membres ;
- consultation du **catalogue de permissions** ;
- suivi et renvoi des **invitations** ;
- fourniture d'un **seed** reproductible et d'un **script de configuration Keycloak** idempotent.

Les rôles et permissions restent entièrement contrôlés par le backend. Keycloak ne porte que les identités, les mots de passe et les sessions.

---

## 2. Tâches réalisées

### 2.1 Rôles

- `RolesController` :
  - `GET /roles`, `GET /roles/:id` — lecture ;
  - `POST /roles`, `PATCH /roles/:id`, `DELETE /roles/:id` — cycle de vie ;
  - `PUT /roles/:id/permissions` — remplacement atomique des permissions.
- `RolesService` :
  - unicité du `code` (erreur `409` explicite) ;
  - liste triée avec les rôles système en tête ;
  - comptage des utilisateurs et groupes rattachés ;
  - validation que toutes les permissions demandées existent ;
  - remplacement des permissions dans une transaction ;
  - **protections des rôles système** : pas de désactivation, pas de modification des permissions, pas de suppression ;
  - refus de supprimer un rôle encore attribué à un utilisateur ou à un groupe (`409`).
- Champ `roleFacturation` sur `Role` : permet de dériver le champ legacy `Utilisateur.role` utilisé par le module facturation, sans coupler le RBAC aux tables métier.

### 2.2 Permissions

- `PermissionsController` : `GET /permissions` derrière la permission `permissions.lire`.
- Les permissions sont **exposées en lecture seule** : le catalogue est versionné dans le code (`permission-catalog.ts`) et synchronisé par le seed. Aucune API ne permet de créer une permission arbitraire.
- `PermissionsService` regroupe les permissions par module pour l'écran d'administration.

### 2.3 Groupes

- `GroupesController` :
  - `GET /groupes`, `GET /groupes/:id` ;
  - `POST /groupes`, `PATCH /groupes/:id`, `DELETE /groupes/:id` ;
  - `PUT /groupes/:id/roles`, `PUT /groupes/:id/membres`.
- `GroupesService` :
  - types métier `POSTE`, `SERVICE`, `DIRECTION`, `AGENCE`, `AUTRE` (enum PostgreSQL) ;
  - unicité du `code` ;
  - détail avec la liste des membres actifs ;
  - remplacement transactionnel des rôles et des membres ;
  - refus de supprimer un groupe contenant encore des membres (`409`).
- Les groupes sont des **données métier PostgreSQL** : ils ne sont ni créés ni synchronisés dans Keycloak.

### 2.4 Invitations

- `InvitationsController` :
  - `GET /invitations?statut=&email=` ;
  - `POST /invitations/:id/renvoyer` ;
  - `POST /invitations/:id/annuler`.
- `InvitationsService` :
  - création de la trace locale avant l'appel Keycloak ;
  - envoi via `execute-actions-email` avec `VERIFY_EMAIL`, `UPDATE_PROFILE`, `UPDATE_PASSWORD` ;
  - expiration à 72 heures ;
  - statuts `EN_ATTENTE`, `ENVOYEE`, `ACCEPTEE`, `EXPIREE`, `ANNULEE`, `ECHEC` ;
  - marquage paresseux des invitations expirées à chaque lecture ;
  - renvoi possible depuis `EN_ATTENTE`, `ENVOYEE`, `EXPIREE` ou `ECHEC` ;
  - annulation impossible après acceptation ;
  - un échec d'envoi n'est pas levé lors de la création : l'invitation reste consultable et renvoyable ;
  - `marquerAcceptees(email)` appelé par le callback BFF pour solder l'invitation à la première connexion.

### 2.5 Seed et configuration

- `scripts/seed-securite.ts` :
  - `upsert` des **52 permissions** du catalogue ;
  - `upsert` du rôle système `ADMIN` et remplacement de ses permissions ;
  - création optionnelle de l'administrateur initial (`SECURITE_ADMIN_EMAIL`, `SECURITE_ADMIN_NOM`) ;
  - soit un mot de passe de bootstrap (`SECURITE_ADMIN_PASSWORD`, minimum 8 caractères, aucun stockage en base) ;
  - soit une invitation Keycloak si aucun mot de passe n'est fourni ;
  - liaison idempotente du compte local et de l'identité Keycloak, avec refus d'une double liaison.
- `scripts/keycloak-setup.sh` :
  - création du realm `cem` s'il n'existe pas ;
  - paramètres de sécurité : `registrationAllowed=false`, e-mail comme identifiant, vérification e-mail, unicité des e-mails, pas de modification du username ;
  - durées : access token `1800 s`, SSO idle `1800 s`, SSO max `1296000 s`, rotation des refresh tokens (`refreshTokenMaxReuse=0`) ;
  - SMTP Mailpit en développement ;
  - thème `cem`, locale française, nom d'affichage CEM ;
  - client BFF confidentiel, flux standard uniquement, PKCE S256, deux URI de redirection, pas d'Implicit, pas de Direct Access Grants ;
  - mapper d'audience `frais-medicaux-cem-api` ;
  - client admin avec service account, scope natif **`kc-admin-api`** requis par Keycloak 26 ;
  - attribution du rôle `manage-users` du client `realm-management` au service account ;
  - script idempotent (`update` si le client existe déjà), validé par `sh -n`.
- `tsconfig.seed-securite.json` et script npm `seed:securite` ; sortie `/dist-seed-securite` ignorée par Git.

---

## 3. Méthode et choix techniques

- **Catalogue fermé** : les permissions sont du code, pas des données libres. Cela évite qu'un administrateur invente une permission qui ne correspond à aucun contrôle réel.
- **Rôles système immuables** : `ADMIN` est créé avec `estSysteme=true`. Ses permissions ne peuvent pas être retirées par l'API, ce qui garantit qu'un administrateur ne peut pas se verrouiller hors du système.
- **Remplacement plutôt que patch** : `PUT .../permissions`, `PUT .../roles` et `PUT .../membres` remplacent l'ensemble de la relation dans une transaction. L'état envoyé est l'état final, ce qui simplifie l'audit et évite les divergences.
- **Groupes sans Keycloak** : un groupe représente une structure métier (poste, service, direction, agence). Il n'a pas de traduction dans Keycloak, ce qui évite une synchronisation bidirectionnelle fragile.
- **Invitation native** : Keycloak génère et signe les action tokens ; le backend ne manipule ni jeton d'action ni mot de passe. La table `Invitation` ne sert qu'au suivi métier.
- **Trace avant envoi** : la ligne d'invitation est créée avant l'appel réseau. Un échec SMTP ou Admin REST devient un statut `ECHEC` consultable, au lieu de perdre l'information.
- **Bootstrap contrôlé** : le seed accepte un mot de passe uniquement pour le tout premier administrateur. C'est une exception opérationnelle documentée, à restreindre en production.
- **Script idempotent** : `keycloak-setup.sh` peut être rejoué sans dupliquer les clients ni écraser les secrets au hasard, ce qui rend l'environnement reproductible.

---

## 4. Fichiers concernés

| Fichier / dossier | Nature |
|---|---|
| `src/modules/securite/roles/` | Service, contrôleur et DTO des rôles. |
| `src/modules/securite/permissions/` | Service et contrôleur de lecture des permissions. |
| `src/modules/securite/groupes/` | Service, contrôleur et DTO des groupes. |
| `src/modules/securite/invitations/` | Service, contrôleur et DTO des invitations. |
| `src/modules/securite/dtos/securite.dto.ts` | DTO partagés. |
| `src/modules/securite/securite.module.ts` | Assemblage du module RBAC complet. |
| `scripts/seed-securite.ts` | Synchronisation du catalogue, rôle `ADMIN`, bootstrap admin. |
| `scripts/keycloak-setup.sh` | Configuration reproductible du realm et des clients. |
| `tsconfig.seed-securite.json` | Compilation du seed. |
| `.gitignore` | Exclusion de `/dist-seed-securite`. |
| `package.json` | Script `seed:securite` (ajouté avec les dépendances au commit 3). |

---

## 5. Vérifications

- `npm run build` : **succès**.
- `npm run lint` : **aucun warning dans le module `securite`**.
- `sh -n scripts/keycloak-setup.sh` : **syntaxe valide**.
- Seed exécuté sur la base de développement :
  - **52 permissions** synchronisées ;
  - **1 rôle** `ADMIN` créé avec toutes les permissions ;
  - administrateur local créé et lié à Keycloak ;
  - invitation acceptée et parcours profil + mot de passe validé.
- Keycloak : client BFF en flux standard + PKCE S256, client admin avec scope `kc-admin-api` et rôle `manage-users`, Admin REST opérationnel.
- Aucun secret en clair dans `scripts/`, `src/modules/auth/`, `src/modules/securite/` et `keycloak-theme/src/`.

---

## 6. Améliorations possibles

1. **Restreindre le bootstrap par mot de passe** : le réserver à un environnement de développement, ou exiger une variable explicite `SECURITE_ALLOW_PASSWORD_BOOTSTRAP=true`.
2. **Journal d'audit RBAC** : tracer qui a créé/modifié un rôle, un groupe ou une invitation, avec avant/après.
3. **Tests automatisés** : couvrir les protections des rôles système, l'unicité des codes, le remplacement transactionnel et les transitions d'invitation.
4. **Pagination** : les listes de rôles, groupes et invitations sont aujourd'hui retournées en entier.
5. **Validation des codes** : imposer un format (`^[A-Z][A-Z0-9_]*$`) pour éviter les codes ambigus ou localisés.
6. **Suppression logique des groupes** : aujourd'hui la suppression est physique et bloquée s'il reste des membres ; un statut `actif` existe déjà mais n'est pas exploité dans les contraintes.
7. **Nettoyage des invitations expirées** : job planifié ou purge au-delà d'un délai de rétention.
8. **Rate limiting sur le renvoi d'invitation** : éviter le spam d'e-mails.
9. **Vérification de l'e-mail avant création locale** : le seed fait confiance à l'e-mail fourni ; une vérification explicite serait plus sûre en production.
10. **Documenter les codes de permission** : générer une page de référence à partir du catalogue pour les équipes frontend.

---

## 7. Conclusion

Le backend expose désormais une administration RBAC complète et cohérente : rôles, permissions en lecture seule, groupes métier et invitations natives Keycloak. Les rôles système sont protégés, les remplacements de relations sont transactionnels et l'environnement Keycloak est reproductible via un script idempotent. Les points à traiter avant production sont surtout l'audit trail, les tests automatisés et l'encadrement du bootstrap administrateur.
