# Audit — Orchestration des comptes utilisateurs et invitation

**Commit associé :** `feat(utilisateurs): orchestrer les comptes et l'invitation`
**Date :** 6 décembre 2026
**Périmètre :** `src/modules/utilisateur/`, `src/app.module.ts`, test du contrôleur utilisateur
**Statut :** prêt à être commité

---

## 1. Objectif

Faire du module utilisateurs le point d'orchestration entre deux systèmes :

- **Keycloak** : identité, e-mail, mot de passe, état du compte, sessions ;
- **PostgreSQL** : compte local, rôles RBAC, groupes, invitations, profil.

La création d'un utilisateur ne saisit jamais de mot de passe : elle pré-provisionne l'identité Keycloak puis déclenche une **invitation native** (`VERIFY_EMAIL`, `UPDATE_PROFILE`, `UPDATE_PASSWORD`). L'utilisateur choisit lui-même son mot de passe.

---

## 2. Tâches réalisées

### 2.1 Contrôleur

Toutes les routes sont protégées par `SessionAuthGuard`, `CsrfGuard` et `PermissionsGuard` :

| Route | Permission |
|---|---|
| `GET /utilisateurs` | `utilisateurs.lire` |
| `GET /utilisateurs/:id` | `utilisateurs.lire` |
| `POST /utilisateurs` | `utilisateurs.inviter` |
| `PATCH /utilisateurs/:id` | `utilisateurs.modifier` |
| `PUT /utilisateurs/:id/roles` | `utilisateurs.roles.gerer` |
| `PUT /utilisateurs/:id/groupes` | `utilisateurs.groupes.gerer` |
| `POST /utilisateurs/:id/desactiver` | `utilisateurs.supprimer` |
| `POST /utilisateurs/:id/reactiver` | `utilisateurs.modifier` |
| `GET /utilisateurs/:id/profil` | `utilisateurs.lire` |

- Création et modification acceptent une **photo de profil** optionnelle via `multipart/form-data`.
- Pipe de validation local : `transform`, `whitelist`, `forbidNonWhitelisted`.
- Documentation Swagger des réponses et des corps.
- Le test `test/facturation/utilisateur.controller.spec.ts` a été adapté à la nouvelle signature du contrôleur (service + stockage de fichiers).

### 2.2 Création et invitation

- Chargement préalable des rôles et groupes demandés :
  - rejet des codes inconnus, inactifs ou dupliqués ;
  - rejet des groupes inconnus ou inactifs.
- Vérification de l'unicité de l'e-mail côté PostgreSQL avant tout appel Keycloak.
- Création de l'identité Keycloak **d'abord** (`enabled`, e-mail, prénom).
- Création du compte local avec `keycloakId`, rôles, groupes, profil et champ legacy `role`.
- **Compensation** : si la création locale échoue, l'identité Keycloak créée dans cet appel est supprimée ; un échec de nettoyage est journalisé sans masquer l'erreur d'origine.
- Envoi de l'invitation après la création locale.
- Réponse enrichie : message, utilisateur et invitation. Un échec d'envoi n'annule pas la création ; l'invitation est renvoyable.

### 2.3 Modification

- Mise à jour de l'identité Keycloak (e-mail, prénom) puis du compte local.
- En cas d'échec local après une mise à jour Keycloak, **restauration** des anciennes valeurs Keycloak (`email`, `username`, `firstName`) ; l'échec de restauration est journalisé.
- Gestion des conflits d'e-mail Keycloak (`409`) et des indisponibilités (`502`).
- Mise à jour optionnelle de la photo de profil.

### 2.4 Rôles, groupes et rôle legacy

- `PUT /utilisateurs/:id/roles` et `PUT /utilisateurs/:id/groupes` remplacent les relations dans une transaction.
- Validation de l'existence et de l'état actif des rôles/groupes.
- Le champ `Utilisateur.role` (enum historique `OPERATEUR`, `ADJOINT`, `CHEF`) est **dérivé** des rôles RBAC via `roleFacturation`, avec priorité `CHEF > ADJOINT > OPERATEUR`.
- Ce champ legacy est conservé uniquement pour la compatibilité avec le module facturation.

### 2.5 Désactivation et réactivation

- Désactivation :
  - passage de `actif` à `false` en base ;
  - révocation de toutes les sessions locales ;
  - désactivation de l'utilisateur Keycloak ;
  - fermeture des sessions Keycloak.
  - Les échecs Keycloak sont journalisés : le compte local reste désactivé, ce qui bloque déjà l'accès via le BFF.
- Réactivation :
  - réactivation Keycloak d'abord ;
  - puis passage de `actif` à `true`.
  - Une erreur Keycloak est traduite et empêche la réactivation locale.
- Les deux opérations sont idempotentes : un compte déjà actif/inactif est retourné tel quel.

### 2.6 Liste, filtres et profil

- Filtres : rôle legacy (`ADJOINT,CHEF`), `actif`, recherche insensible sur nom et e-mail.
- Tri : actifs d'abord, puis nom, puis id.
- Les rôles et groupes inactifs sont exclus des réponses.
- `GET /utilisateurs/:id/profil` renvoie l'image stockée avec le bon type MIME.

### 2.7 Câblage applicatif

- `AppModule` importe `AuthModule` et `SecuriteModule`.
- `UtilisateurModule` importe `PrismaModule`, `StorageModule`, `AuthModule` et `SecuriteModule`.

---

## 3. Méthode et choix techniques

- **Keycloak d'abord, PostgreSQL ensuite** : cela garantit qu'un compte local possède toujours une identité Keycloak valide. Le cas inverse laisserait des comptes inutilisables.
- **Compensation explicite** : chaque création d'identité connaît un chemin de retour. C'est une saga locale simple, adaptée à un monolithe.
- **Pas de mot de passe applicatif** : le DTO de création n'expose aucun champ de mot de passe. Le mot de passe naît dans Keycloak via l'action token.
- **Invitation non bloquante** : l'administration n'échoue pas si le SMTP est indisponible ; l'invitation passe en `ECHEC` et peut être renvoyée.
- **Révocation en cascade** : désactiver un compte local révoque les sessions locales et ferme les sessions Keycloak, pour couper l'accès immédiatement.
- **Rôle legacy dérivé** : la priorité est centralisée dans `PRIORITE_ROLE`, ce qui évite que le module facturation dépende directement du RBAC.
- **Transactions Prisma** : les remplacements de rôles et de groupes sont atomiques.
- **Validation stricte** : `forbidNonWhitelisted` empêche l'injection de champs non prévus dans les DTO.

---

## 4. Fichiers concernés

| Fichier | Nature |
|---|---|
| `src/modules/utilisateur/utilisateur.controller.ts` | Routes, gardes, permissions, upload de profil. |
| `src/modules/utilisateur/utilisateur.service.ts` | Orchestration Keycloak/PostgreSQL, compensation, rôles, désactivation. |
| `src/modules/utilisateur/utilisateur.module.ts` | Dépendances du module. |
| `src/modules/utilisateur/dtos/utilisateur.dto.ts` | DTO de création, modification, rôles, groupes, filtres et réponses. |
| `src/modules/utilisateur/utilisateur.service.spec.ts` | Tests unitaires du service. |
| `test/facturation/utilisateur.controller.spec.ts` | Test du contrôleur adapté à la nouvelle signature. |
| `src/app.module.ts` | Import de `AuthModule` et `SecuriteModule`. |

---

## 5. Vérifications

- `npx vitest run src/modules/utilisateur/utilisateur.service.spec.ts` : **5 tests passés**.
- `npm run build` : **succès**.
- `npm run lint` : **aucun warning dans `utilisateur`**.
- Parcours réel :
  - création d'un utilisateur avec rôles et groupes ;
  - invitation reçue dans Mailpit ;
  - définition du profil et du mot de passe via le thème CEM ;
  - connexion BFF de l'utilisateur invité ;
  - désactivation : sessions locales et Keycloak coupées ;
  - réactivation : connexion possible à nouveau.
- Aucune modification dans `facturation`, `regles-prise-en-charge` ou `plafond`.

---

## 6. Améliorations possibles

1. **Tests d'intégration** : couvrir la compensation (échec Prisma après création Keycloak) et la restauration lors d'une modification.
2. **File d'attente d'invitation** : remplacer l'appel synchrone par un job avec réessais exponentiels.
3. **Suppression de compte** : la désactivation est logique ; prévoir une procédure RGPD de suppression/anonymisation.
4. **Protection anti-auto-désactivation** : empêcher un administrateur de désactiver ou de retirer son propre rôle `ADMIN`.
5. **Vérification de l'e-mail** : s'assurer que Keycloak exige `VERIFY_EMAIL` avant la première connexion BFF.
6. **Idempotence de création** : accepter une clé d'idempotence pour éviter les doublons en cas de retry réseau.
7. **Pagination et tri serveur** : la liste renvoie aujourd'hui tous les utilisateurs.
8. **Suppression de la photo** : prévoir un endpoint dédié et le nettoyage du fichier orphelin.
9. **Journal d'audit** : tracer les changements de rôles, groupes et états de compte.
10. **Migration finale du champ `role`** : supprimer la dépendance legacy une fois le module facturation migré vers le RBAC.

---

## 7. Conclusion

Le module utilisateurs réalise une orchestration robuste entre Keycloak et PostgreSQL : aucune donnée d'authentification en base, invitation native, compensation en cas d'échec et révocation immédiate des accès à la désactivation. La principale dette assumée est la conservation du champ `role` legacy, nécessaire tant que le module facturation n'utilise pas le nouveau RBAC.
