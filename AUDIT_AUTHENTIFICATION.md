# Audit d'implémentation — Authentification Keycloak, BFF et RBAC

**Projet :** `frais-medicaux-cem-backend`
**Branche :** `feat/authentification`
**Commit de base :** `2aefc73` (`feat(agent): add retire agent endpoint,repository,use case`)
**Date de l'audit :** 6 décembre 2026
**Statut :** implémentation réalisée et découpée en **7 commits thématiques** (aucun push, aucune nouvelle branche)
**Périmètre audité :** backend NestJS, schéma Prisma `securite`, configuration Keycloak, thème Keycloakify `keycloak-theme/`

---

## Sommaire

1. [Résumé exécutif](#1-résumé-exécutif)
2. [Périmètre et méthode](#2-périmètre-et-méthode)
3. [Architecture retenue](#3-architecture-retenue)
4. [Décisions d'architecture](#4-décisions-darchitecture)
5. [Travaux réalisés](#5-travaux-réalisés)
6. [API exposée](#6-api-exposée)
7. [Contrôles de sécurité](#7-contrôles-de-sécurité)
8. [Matrice de conformité aux exigences](#8-matrice-de-conformité-aux-exigences)
9. [Tests et validations exécutés](#9-tests-et-validations-exécutés)
10. [Fichiers modifiés et créés](#10-fichiers-modifiés-et-créés)
11. [Risques résiduels](#11-risques-résiduels)
12. [Recommandations](#12-recommandations)
13. [Reproductibilité](#13-reproductibilité)
14. [Conclusion](#14-conclusion)

---

## 1. Résumé exécutif

L'authentification a été externalisée vers **Keycloak 26.8.2** (realm `cem`) et l'application expose désormais un **BFF** (Backend For Frontend) qui :

- met en œuvre uniquement le flux **OAuth2 Authorization Code + PKCE S256**, avec `state`, `nonce` et `code_verifier` ;
- conserve les jetons **côté serveur**, chiffrés en base (AES-256-GCM) ;
- remet au navigateur un **cookie de session opaque, HttpOnly, SameSite=Lax** ;
- protège les mutations par un **jeton CSRF** transmis via l'en-tête `X-CSRF-Token`.

Le contrôle d'accès est assuré par un **RBAC détenu par le backend** : utilisateurs ↔ rôles, rôles ↔ permissions, groupes métier ↔ rôles, utilisateurs ↔ groupes. Les permissions effectives sont l'**union des rôles directs et des rôles hérités des groupes**. Aucun mot de passe n'est stocké dans PostgreSQL.

L'inscription est **sur invitation uniquement** : un administrateur crée l'identité Keycloak et le compte local, puis Keycloak envoie un e-mail d'actions natives (`VERIFY_EMAIL`, `UPDATE_PROFILE`, `UPDATE_PASSWORD`).

Un **thème Keycloakify autonome** (`keycloak-theme/`) reprend l'identité visuelle de `fm-cem-fd` (panneau slate/rouge CEM, logo officiel Caisse d'Épargne, interface française). Il a été construit, déployé dans Keycloak et vérifié visuellement.

**État vérifié :** 52 permissions, 1 rôle système `ADMIN`, 1 utilisateur (`admin@cem.local`), 1 invitation acceptée, 5 sessions (3 révoquées, 2 expirées en attente de révocation paresseuse). Keycloak ne contient qu'un utilisateur, `admin@cem.local`, vérifié et actif.

**Points ouverts principaux :** le frontend `fm-cem-fd` n'est pas encore branché sur le BFF ; les modules `facturation`, `regles-prise-en-charge` et `plafond` conservent leur contrôle d'accès historique ; les tests automatisés du noyau auth/RBAC restent à écrire ; le bootstrap administrateur via `SECURITE_ADMIN_PASSWORD` constitue une exception opérationnelle à l'invitation.

---

## 2. Périmètre et méthode

### 2.1 Inclus dans l'audit

- Le noyau d'authentification BFF (`src/modules/auth/`).
- Le RBAC, les rôles, permissions, groupes et invitations (`src/modules/securite/`).
- L'orchestration des utilisateurs (`src/modules/utilisateur/`).
- Le schéma Prisma `securite` et la refonte du modèle `Utilisateur`.
- La configuration du realm et des clients Keycloak (`scripts/keycloak-setup.sh`).
- Le thème Keycloakify (`keycloak-theme/`).
- La configuration d'environnement, le seed et les scripts d'exploitation.
- Les tests et validations exécutés.

### 2.2 Exclus ou laissés en l'état

- Les modules métier `facturation`, `regles-prise-en-charge` et `plafond` : **aucune modification** dans ces répertoires.
- Le frontend `fm-cem-fd` : non modifié, toujours sur son authentification factice.
- Le déploiement (Docker de production, TLS, domaines, reverse proxy, sauvegardes).
- Le durcissement secondaire : Swagger public, CORS au-delà du frontend local, limitation de débit, MFA.
- Les schémas `acte` et `facturation` du périmètre de permissions.

### 2.3 Méthode

L'audit s'appuie sur :

1. la lecture du code réellement présent dans l'arborescence ;
2. l'inspection de la base PostgreSQL et de Keycloak ;
3. l'exécution des contrôles de qualité (`lint`, `build`, tests unitaires) ;
4. des parcours de bout en bout automatisés (BFF et invitation) et des vérifications visuelles Puppeteer ;
5. la comparaison avec les exigences validées en amont.

Les constats sont datés du 3 décembre 2026. Les secrets et mots de passe de test ne sont pas reproduits dans ce document.

---

## 3. Architecture retenue

### 3.1 Vue d'ensemble

```text
┌────────────────────┐        ┌──────────────────────────────┐
│  Navigateur        │        │  Keycloak 26.8.2 (realm cem) │
│  Frontend :5173    │        │  :8080                       │
└─────────┬──────────┘        └──────────────┬───────────────┘
          │ cookie opaque HttpOnly            │ Authorization Code + PKCE S256
          │ + X-CSRF-Token                    │ e-mail d'invitation (actions)
          ▼                                   │
┌─────────────────────────────────────────────┴───────────────┐
│  Backend NestJS — BFF :3000                                 │
│                                                             │
│  /auth/*        → OIDC, session, CSRF, logout               │
│  /utilisateurs  → orchestration utilisateurs + invitation   │
│  /roles         → RBAC                                      │
│  /permissions   → catalogue contrôlé                        │
│  /groupes       → groupes métier                            │
│  /invitations   → suivi des invitations                     │
│                                                             │
│  Jetons Keycloak chiffrés AES-256-GCM en session            │
│  Permissions effectives = rôles directs ∪ rôles de groupes  │
└───────────────┬─────────────────────────────┬───────────────┘
                │ Prisma                       │ Admin REST
                ▼                              ▼
┌───────────────────────────┐      ┌───────────────────────────┐
│ PostgreSQL                │      │ Keycloak Admin API        │
│ schéma securite + métier  │      │ client service account    │
└───────────────────────────┘      └───────────────────────────┘
```

### 3.2 Flux de connexion

```text
Frontend                Backend BFF                 Keycloak
   │                         │                         │
   │ GET /auth/connexion     │                         │
   ├────────────────────────►│                         │
   │                         │ state + nonce + PKCE    │
   │                         │ cookie transaction JWE  │
   │ 302 vers Keycloak       │                         │
   │◄────────────────────────┤                         │
   ├──────────────────────────────────────────────────►│
   │                         │                         │ login
   │ 302 /auth/callback?code │                         │
   │◄──────────────────────────────────────────────────┤
   ├────────────────────────►│                         │
   │                         │ échange code + verifier │
   │                         ├────────────────────────►│
   │                         │◄────────────────────────┤
   │                         │ vérifie state/nonce     │
   │                         │ lie keycloakId ↔ compte │
   │                         │ crée session chiffrée   │
   │ 302 frontend            │ cookie HttpOnly         │
   │◄────────────────────────┤                         │
```

### 3.3 Flux d'invitation

```text
Admin → POST /utilisateurs
      → création identité Keycloak (sans mot de passe)
      → création compte PostgreSQL + rôles/groupes
      → POST Keycloak execute-actions-email
           actions : VERIFY_EMAIL, UPDATE_PROFILE, UPDATE_PASSWORD
      → e-mail reçu (Mailpit en développement)
      → l'utilisateur choisit son mot de passe dans Keycloak
      → retour /auth/registration/complete
      → connexion BFF normale
```

---

## 4. Décisions d'architecture

| Décision | Justification | Mise en œuvre |
|---|---|---|
| BFF plutôt que SPA publique | Les jetons ne doivent jamais être exposés au JavaScript du navigateur. | Client Keycloak confidentiel, jetons côté serveur, cookie opaque. |
| Authorization Code + PKCE S256 uniquement | Évite l'interception du code et les flux dépréciés. | `openid-client`, `state`, `nonce`, `code_verifier` ; Direct Access Grants et Implicit désactivés. |
| Cookie de session opaque | Aucun contenu sensible lisible par le navigateur. | Valeur aléatoire ; seul son hash SHA-256 est stocké comme identifiant de session. |
| CSRF par jeton d'en-tête | Les cookies SameSite=Lax ne suffisent pas seuls pour les mutations. | `CsrfGuard` sur toutes les méthodes non idempotentes authentifiées. |
| RBAC en PostgreSQL | Keycloak gère les identités, pas les permissions métier. | Tables `securite.roles`, `permissions`, `groupes`, jointures. |
| Groupes métier locaux | Les groupes CEM (`POSTE`, `SERVICE`, `DIRECTION`, `AGENCE`, `AUTRE`) sont des données métier. | Aucune synchronisation de groupes vers Keycloak. |
| Invitation native Keycloak | Évite de réimplémenter la création de mot de passe et la vérification d'e-mail. | `execute-actions-email` + action token. |
| Thème Keycloakify séparé | Le thème ne doit pas dépendre de NestJS ni modifier `fm-cem-fd`. | Projet autonome dans `keycloak-theme/`, JAR déployé. |
| Deux clients Keycloak | Séparer le flux utilisateur de l'administration REST. | `frais-medicaux-cem-bff` et `frais-medicaux-cem-admin`. |
| Conservation transitoire de `Utilisateur.role` | Le module facturation historique dépend encore de ce champ. | Champ dérivé des rôles RBAC lors des affectations. |

---

## 5. Travaux réalisés

### 5.1 Modèle de données

Le schéma Prisma `securite` a été ajouté, ainsi que les modèles suivants :

| Modèle | Rôle | Points notables |
|---|---|---|
| `Utilisateur` | Compte local lié à une identité Keycloak | `keycloakId` UUID unique et nullable (pré-provisionnement), `email` unique, `actif`, plus de `username` ni `mdp`. |
| `Role` | Rôle applicatif | `code` unique, `estSysteme`, `actif`, `roleFacturation` (pont legacy), timestamps. |
| `Permission` | Permission atomique | `code` unique, `module`, description. |
| `UtilisateurRole` | Affectation directe | Clé composite utilisateur/rôle. |
| `RolePermission` | Contenu d'un rôle | Clé composite rôle/permission. |
| `Groupe` | Groupe métier | `code` unique, `type` (`POSTE`, `SERVICE`, `DIRECTION`, `AGENCE`, `AUTRE`), `actif`. |
| `GroupeRole` | Rôles portés par un groupe | Héritage de permissions. |
| `GroupeMembre` | Appartenance utilisateur/groupe | Clé composite. |
| `Invitation` | Suivi de l'invitation | Statuts `EN_ATTENTE`, `ENVOYEE`, `ACCEPTEE`, `EXPIREE`, `ANNULEE`, `ECHEC` ; expiration, erreur, createur. |
| `Session` | Session BFF | ID = hash du cookie, jetons chiffrés, échéances, révocation. |

**Migration :** `prisma/migrations/20261202120000_authentification_securite/migration.sql`.

Elle :

- crée le schéma `securite` et les enums `type_groupe`, `statut_invitation` ;
- crée les tables RBAC, invitations et sessions ;
- supprime `utilisateur.mot_de_passe` et `utilisateur.username` ;
- ajoute `keycloak_id`, `actif`, `created_at`, `updated_at` ;
- conserve `role` avec la valeur par défaut `operateur`.

La migration `20261201083329_add_suppresion_cause` a été restaurée depuis `13357bb` ; elle était absente de l'arborescence de travail.

**Constat :** aucune occurrence de `mdp`, `password`, `motDePasse` ou `username` dans les modèles Prisma. Les seules occurrences de mot de passe dans le code concernent l'API Admin Keycloak (création/reset), jamais un stockage PostgreSQL.

### 5.2 BFF et flux OIDC

Fichiers principaux :

- `src/modules/auth/auth.controller.ts`
- `src/modules/auth/auth.service.ts`
- `src/modules/auth/keycloak/keycloak-oidc.service.ts`
- `src/modules/auth/keycloak/keycloak-admin.service.ts`
- `src/modules/auth/session/session.service.ts`
- `src/modules/auth/session/cookie.util.ts`
- `src/modules/auth/crypto/token-cipher.service.ts`
- `src/modules/auth/guards/session-auth.guard.ts`
- `src/modules/auth/guards/csrf.guard.ts`

Points vérifiés :

- découverte OIDC via `openid-client`, avec timeout configurable ;
- génération cryptographique de `state`, `nonce`, `code_verifier` et `code_challenge` S256 ;
- transaction de connexion stockée dans un **JWE chiffré** (`dir` + `A256GCM`), durée 10 minutes, cookie `HttpOnly`, `SameSite=Lax`, chemin `/auth` ;
- validation du `state` avant l'échange de code ;
- validation du `nonce` et de la signature par `openid-client` ;
- échange du code avec le **client confidentiel** et le `code_verifier` ;
- liaison de l'identité : recherche par `keycloakId`, puis par e-mail vérifié ;
- refus des comptes non provisionnés, inactifs, ou dont l'e-mail n'est pas vérifié lors de la première liaison ;
- création de la session serveur et redirection vers le frontend ;
- protection contre les redirections ouvertes : `returnTo` doit commencer par `/` et ne pas commencer par `//` ;
- déconnexion : révocation du refresh token auprès de Keycloak, construction de l'URL de fin de session, révocation locale, suppression du cookie ;
- en cas d'échec du callback, redirection générique vers `/?erreur=authentification` sans fuite de détail.

### 5.3 Sessions et cookies

| Élément | Implémentation |
|---|---|
| Cookie de session | Nom configurable (`cem_session`), opaque, `HttpOnly`, `SameSite=Lax`, `Secure` configurable, `Path=/`, durée = TTL absolu. |
| Identifiant de session | Hash SHA-256 du cookie ; le cookie brut n'est jamais stocké. |
| Jetons | Access, refresh et ID tokens chiffrés en AES-256-GCM avec IV aléatoire et tag d'authentification. |
| CSRF | Jeton aléatoire chiffré en base, comparé en temps constant (`timingSafeEqual`). |
| Inactivité | 30 minutes par défaut (`SESSION_IDLE_TTL_SECONDS`). |
| Durée absolue | 15 jours par défaut (`SESSION_ABSOLUTE_TTL_SECONDS`). |
| Rafraîchissement | Automatique 60 secondes avant expiration de l'access token ; rotation du refresh token. |
| Révocation | À la déconnexion, à la désactivation d'un utilisateur, ou si la session est invalide/expirée. |
| Révocation paresseuse | Une session expirée est marquée révoquée lors de sa prochaine utilisation. |

La session est refusée si l'utilisateur local est introuvable ou inactif, même si les jetons Keycloak sont encore valides.

### 5.4 RBAC

Fichiers principaux :

- `src/modules/securite/authorization/authorization.service.ts`
- `src/modules/securite/authorization/permissions.guard.ts`
- `src/modules/securite/authorization/require-permissions.decorator.ts`
- `src/modules/securite/permissions/permission-catalog.ts`
- `src/modules/securite/roles/`
- `src/modules/securite/groupes/`
- `src/modules/securite/invitations/`

Fonctionnement :

1. `SessionAuthGuard` valide le cookie et charge le contexte.
2. `PermissionsGuard` lit les permissions exigées via `@RequiertPermissions(...)`.
3. `AuthorizationService` charge l'utilisateur avec ses rôles directs actifs et les rôles actifs de ses groupes actifs.
4. Les permissions effectives sont l'union des permissions de ces rôles.
5. Si une permission manque, la réponse est `403 Forbidden` ; sans authentification, `401 Unauthorized`.

Le catalogue est **versionné avec le code** et synchronisé par le seed. Il contient **52 permissions** :

| Module | Permissions | Nombre |
|---|---|---|
| `utilisateurs` | `lire`, `creer`, `modifier`, `supprimer`, `inviter`, `roles.gerer`, `groupes.gerer` | 7 |
| `roles` | `lire`, `creer`, `modifier`, `supprimer`, `permissions.gerer` | 5 |
| `permissions` | `lire` | 1 |
| `groupes` | `lire`, `creer`, `modifier`, `supprimer`, `membres.gerer`, `roles.gerer` | 6 |
| `invitations` | `lire` | 1 |
| `agents` | `lire`, `creer`, `modifier`, `supprimer` | 4 |
| `personnes` | `lire`, `creer`, `modifier`, `supprimer` | 4 |
| `attestations` | `lire`, `creer`, `modifier`, `supprimer` | 4 |
| `beneficiaires` | `lire`, `creer`, `modifier`, `supprimer` | 4 |
| `prestataires` | `lire`, `creer`, `modifier`, `supprimer` | 4 |
| `lieux` | `lire`, `creer`, `modifier`, `supprimer` | 4 |
| `structures` | `lire`, `creer`, `modifier`, `supprimer` | 4 |
| `categories` | `lire`, `creer`, `modifier`, `supprimer` | 4 |
| **Total** | | **52** |

**Exclusions volontaires :** aucune permission pour les schémas `acte` et `facturation`, conformément à la décision de conserver leur contrôle d'accès historique.

**Protections des rôles système :**

- un rôle `estSysteme` ne peut pas être supprimé ;
- il ne peut pas être désactivé ;
- ses permissions ne peuvent pas être modifiées ;
- le rôle `ADMIN` est créé par le seed avec les 52 permissions.

**Groupes :** les types sont `POSTE`, `SERVICE`, `DIRECTION`, `AGENCE`, `AUTRE`. Les groupes sont uniquement des données PostgreSQL ; aucun groupe n'est synchronisé vers Keycloak. Un groupe peut porter des rôles, qui accordent leurs permissions à ses membres.

### 5.5 Utilisateurs et invitations

Le module `src/modules/utilisateur/` orchestre la coexistence Keycloak/PostgreSQL :

- **Création** : vérification de l'unicité de l'e-mail, création de l'identité Keycloak sans mot de passe, création du compte local avec rôles et groupes, puis envoi de l'invitation. En cas d'échec de la création PostgreSQL après création Keycloak, l'identité Keycloak est supprimée (compensation).
- **Modification** : nom, e-mail, rôle de facturation legacy, image de profil. L'e-mail est propagé à Keycloak.
- **Rôles** : remplacement transactionnel des rôles directs ; dérivation du champ legacy `role` à partir des rôles RBAC.
- **Groupes** : remplacement transactionnel des appartenances.
- **Désactivation** : passage à `actif=false`, révocation de toutes les sessions locales, désactivation Keycloak et fermeture des sessions Keycloak.
- **Réactivation** : réactivation locale et Keycloak.
- **Profil** : lecture de l'image avec contrôle du type MIME et du chemin de stockage.
- **Filtres** : recherche par nom/e-mail, rôle, actif, etc.

**Invitations** (`src/modules/securite/invitations/`) :

- trace locale créée avant l'appel Keycloak ;
- actions natives : `VERIFY_EMAIL`, `UPDATE_PROFILE`, `UPDATE_PASSWORD` ;
- TTL configurable (`KEYCLOAK_INVITATION_TTL_SECONDS`, 7 jours par défaut) ;
- statuts `EN_ATTENTE` → `ENVOYEE` ou `ECHEC` ;
- renvoi possible depuis la liste des invitations ;
- annulation possible tant que l'invitation n'est pas acceptée ;
- expiration marquée à la lecture de la liste ;
- acceptation marquée lors de la connexion BFF réussie ;
- un échec d'envoi n'annule pas la création de l'utilisateur : l'invitation reste consultable et renvoyable.

**Exception de bootstrap :** `scripts/seed-securite.ts` accepte `SECURITE_ADMIN_PASSWORD` pour créer le premier administrateur. C'est une exception opérationnelle au parcours d'invitation, à retirer ou à encadrer strictement en production.

### 5.6 Configuration Keycloak

Realm `cem` vérifié :

| Paramètre | Valeur |
|---|---|
| `loginTheme` | `cem` |
| `displayName` | `Caisse d'Épargne - Frais médicaux` |
| `defaultLocale` / `supportedLocales` | `fr` / `["fr"]` |
| `internationalizationEnabled` | `true` |
| `registrationAllowed` | `false` |
| `registrationEmailAsUsername` | `true` |
| `loginWithEmailAllowed` | `true` |
| `duplicateEmailsAllowed` | `false` |
| `resetPasswordAllowed` | `true` |
| `editUsernameAllowed` | `false` |
| `verifyEmail` | `true` |
| `accessTokenLifespan` | `1800` s |
| `ssoSessionIdleTimeout` | `1800` s |
| `ssoSessionMaxLifespan` | `1296000` s |
| `revokeRefreshToken` | `true` |
| `refreshTokenMaxReuse` | `0` |
| SMTP | Mailpit (`mailpit:1025`, sans authentification) en développement |

Clients :

| Client | Type | Flux | Usage |
|---|---|---|---|
| `frais-medicaux-cem-bff` | Confidentiel | Standard flow uniquement, PKCE S256 | Connexion des utilisateurs. Direct grants et Implicit désactivés. |
| `frais-medicaux-cem-admin` | Confidentiel | Service account uniquement | Appels Admin REST (création, désactivation, e-mails d'actions, sessions). |

Détails du client BFF :

- `redirectUris` : `http://localhost:3000/auth/callback` et `http://localhost:3000/auth/registration/complete` ;
- `webOrigins` : `http://localhost:5173` ;
- `post.logout.redirect.uris` : `http://localhost:5173` (URL exacte, sans joker) ;
- PKCE `S256` ;
- mapper d'audience `frais-medicaux-cem-api` ;
- scopes par défaut : `web-origins`, `acr`, `profile`, `roles`, `basic`, `email`.

Détails du client admin :

- service account activé ;
- rôle realm `manage-users` accordé au service account ;
- **client scope natif `kc-admin-api`** assigné en default. Ce point est indispensable sous Keycloak 26.8.2 : un simple mapper d'audience ne suffit pas à obtenir un jeton accepté par l'Admin REST.
- le jeton du service account contient l'audience Admin REST attendue.

Le script `scripts/keycloak-setup.sh` rend la configuration reproductible (realm, clients, redirections, PKCE, SMTP, thème, locale). Sa syntaxe a été validée avec `sh -n`.

### 5.7 Thème Keycloakify

Le thème est un projet **autonome** dans `keycloak-theme/`, avec son propre `package.json`, ses dépendances et son build Vite. Il ne dépend pas de NestJS et `fm-cem-fd` n'a pas été modifié.

Fichiers principaux :

- `keycloak-theme/src/login/Template.tsx` : structure de page, panneau de marque, logo, messages, champs requis ;
- `keycloak-theme/src/login/styles.css` : identité visuelle slate/rouge CEM, responsive ;
- `keycloak-theme/src/login/pages/Info.tsx` : page d'information personnalisée pour éviter la duplication du titre sur les pages d'action ;
- `keycloak-theme/src/login/KcPage.tsx` : routage des pages Keycloakify, `doUseDefaultCss={false}` ;
- `keycloak-theme/vite.config.ts` : `themeName: "cem"`, `themeVersion: "1.0.0"`, `artifactId: "keycloak-theme-cem"`.

Le thème a été vérifié visuellement avec Puppeteer sur :

- la page de connexion desktop et mobile ;
- l'état d'erreur ;
- la page d'action token (invitation) ;
- la page de profil ;
- la page de mot de passe ;
- la page finale.

Le logo officiel Caisse d'Épargne est utilisé, avec un favicon dédié. Le focus des champs est en bleu ardoise pour le distinguer de l'état d'erreur ; l'astérisque des champs requis est resté en ligne.

Le JAR `keycloak-theme-for-kc-all-other-versions.jar` a été construit, déployé dans `keycloak-dev:/opt/keycloak/providers/keycloak-theme-cem.jar`, et son SHA-256 a été vérifié comme identique au build local. Keycloak a été redémarré et est healthy.

### 5.8 Configuration, seed et exploitation

- `.env.example` documente les variables Keycloak, BFF, session et stockage, avec des placeholders refusés en production.
- `src/common/settings/env.validator.ts` valide les URLs, les TTL, la clé de session (32 octets) et rejette les secrets `change-me` / `dev-*` en production.
- `scripts/seed-securite.ts` synchronise le catalogue de permissions et crée le rôle `ADMIN`, puis le premier administrateur si nécessaire.
- `scripts/keycloak-setup.sh` configure le realm et les deux clients.
- `.gitignore` exclut `/dist-seed-securite`.
- `src/main.ts` active CORS avec `credentials: true`, limité à `FRONTEND_BASE_URL`, et autorise l'en-tête `X-CSRF-Token`.
- `src/app.module.ts` déclare les modules `AuthModule`, `SecuriteModule` et `UtilisateurModule`.

---

## 6. API exposée

### 6.1 Authentification — 8 endpoints

| Méthode | Chemin | Accès | Rôle |
|---|---|---|---|
| `GET` | `/auth/connexion` | Public | Démarre le flux et redirige vers Keycloak. |
| `GET` | `/auth/connexion-url` | Public | Retourne l'URL de connexion et pose le cookie de transaction. |
| `GET` | `/auth/callback` | Public (transaction requise) | Échange le code, crée la session, redirige. |
| `GET` | `/auth/registration/complete` | Public | Retour après les actions d'invitation. |
| `GET` | `/auth/me` | Session | Utilisateur, rôles, groupes, permissions, CSRF. |
| `POST` | `/auth/rafraichir` | Session + CSRF | Rafraîchissement forcé. |
| `POST` | `/auth/deconnexion` | Session + CSRF | Déconnexion locale et Keycloak. |
| `GET` | `/auth/csrf` | Session | Retourne le jeton CSRF. |

### 6.2 Utilisateurs — 9 endpoints

| Méthode | Chemin | Permission |
|---|---|---|
| `GET` | `/utilisateurs` | `utilisateurs.lire` |
| `GET` | `/utilisateurs/:id` | `utilisateurs.lire` |
| `POST` | `/utilisateurs` | `utilisateurs.inviter` |
| `PATCH` | `/utilisateurs/:id` | `utilisateurs.modifier` |
| `PUT` | `/utilisateurs/:id/roles` | `utilisateurs.roles.gerer` |
| `PUT` | `/utilisateurs/:id/groupes` | `utilisateurs.groupes.gerer` |
| `POST` | `/utilisateurs/:id/desactiver` | `utilisateurs.supprimer` |
| `POST` | `/utilisateurs/:id/reactiver` | `utilisateurs.modifier` |
| `GET` | `/utilisateurs/:id/profil` | `utilisateurs.lire` |

### 6.3 Rôles — 6 endpoints

| Méthode | Chemin | Permission |
|---|---|---|
| `GET` | `/roles` | `roles.lire` |
| `GET` | `/roles/:id` | `roles.lire` |
| `POST` | `/roles` | `roles.creer` |
| `PATCH` | `/roles/:id` | `roles.modifier` |
| `PUT` | `/roles/:id/permissions` | `roles.permissions.gerer` |
| `DELETE` | `/roles/:id` | `roles.supprimer` |

### 6.4 Permissions — 1 endpoint

| Méthode | Chemin | Permission |
|---|---|---|
| `GET` | `/permissions` | `permissions.lire` |

### 6.5 Groupes — 7 endpoints

| Méthode | Chemin | Permission |
|---|---|---|
| `GET` | `/groupes` | `groupes.lire` |
| `GET` | `/groupes/:id` | `groupes.lire` |
| `POST` | `/groupes` | `groupes.creer` |
| `PATCH` | `/groupes/:id` | `groupes.modifier` |
| `PUT` | `/groupes/:id/roles` | `groupes.roles.gerer` |
| `PUT` | `/groupes/:id/membres` | `groupes.membres.gerer` |
| `DELETE` | `/groupes/:id` | `groupes.supprimer` |

### 6.6 Invitations — 3 endpoints

| Méthode | Chemin | Permission |
|---|---|---|
| `GET` | `/invitations` | `invitations.lire` |
| `POST` | `/invitations/:id/renvoyer` | `utilisateurs.inviter` |
| `POST` | `/invitations/:id/annuler` | `utilisateurs.inviter` |

**Total : 34 endpoints** protégés par le triptyque `SessionAuthGuard`, `CsrfGuard`, `PermissionsGuard` (hors endpoints publics du flux OIDC).

---

## 7. Contrôles de sécurité

| Contrôle | Implémentation | État |
|---|---|---|
| Flux OIDC | Authorization Code + PKCE S256 uniquement ; Implicit et Direct Access Grants désactivés. | Conforme |
| `state` / `nonce` | Générés aléatoirement, conservés dans un JWE chiffré, vérifiés au callback. | Conforme |
| Client confidentiel | Secret conservé côté backend, jamais exposé au navigateur. | Conforme |
| Jetons | Access/refresh/ID tokens chiffrés AES-256-GCM en base ; jamais dans le cookie. | Conforme |
| Cookie de session | Opaque, `HttpOnly`, `SameSite=Lax`, `Secure` configurable. | Conforme |
| Identifiant de session | Hash SHA-256 du cookie ; cookie brut non stocké. | Conforme |
| CSRF | Jeton aléatoire chiffré, en-tête `X-CSRF-Token`, comparaison en temps constant, méthodes sûres exemptées. | Conforme |
| Fixation de session | Nouveau cookie aléatoire à chaque connexion ; aucune reprise d'un identifiant fourni par le client. | Conforme |
| Expiration | Inactivité 30 min, absolue 15 jours, refresh token Keycloak rotation. | Conforme |
| Révocation | Déconnexion, désactivation, session invalide, échec de rafraîchissement. | Conforme |
| Mots de passe | Jamais stockés dans PostgreSQL ; gérés exclusivement par Keycloak. | Conforme |
| Provisionnement | Compte local obligatoire ; e-mail vérifié requis pour la première liaison ; identité déjà liée refusée. | Conforme |
| Comptes désactivés | Refus à la connexion et refus de session même avec jetons valides. | Conforme |
| RBAC | Permissions lues en base, union rôles directs + rôles de groupes, garde backend. | Conforme |
| Rôles système | Non supprimables, non désactivables, permissions non modifiables. | Conforme |
| Redirections | `returnTo` limité à un chemin interne commençant par `/` et non `//`. | Conforme |
| Erreurs de connexion | Redirection générique, pas de détail sensible renvoyé au frontend. | Conforme |
| Secrets | Variables d'environnement, valeurs par défaut refusées en production. | Conforme |
| CORS | Origine unique du frontend, `credentials: true`, en-tête CSRF autorisé. | Conforme (périmètre local) |
| Journalisation | Événements d'échec OIDC, rafraîchissement, nettoyage Keycloak. | Partiel (pas d'audit trail RBAC) |
| Limitation de débit | Non implémentée côté backend ; non vérifiée côté Keycloak. | À compléter |
| MFA | Disponible dans Keycloak mais non exigée. | À décider |
| Rotation de la clé de session | Une seule clé `SESSION_ENCRYPTION_KEY`. | À planifier |

---

## 8. Matrice de conformité aux exigences

| Exigence | Mise en œuvre | Preuve | Statut |
|---|---|---|---|
| Keycloak gère identités, mots de passe, sessions, authentification | Realm `cem`, utilisateurs Keycloak, mots de passe uniquement dans Keycloak. | Keycloak ne contient que `admin@cem.local` ; modèles Prisma sans mot de passe. | **Conforme** |
| Le backend gère rôles, permissions et groupes | Tables `securite.*`, services et gardes NestJS. | 52 permissions, rôle `ADMIN`, endpoints RBAC. | **Conforme** |
| Aucun mot de passe en PostgreSQL | Colonnes supprimées par migration ; aucun champ de mot de passe dans les modèles. | `grep` des modèles Prisma ; migration. | **Conforme** |
| Authorization Code + PKCE S256 uniquement | `openid-client`, `code_challenge` S256, `state`, `nonce`. | Configuration client BFF ; code `AuthService`. | **Conforme** |
| Pas de Direct Access Grants ni Implicit | Désactivés sur les deux clients. | Vérification Keycloak. | **Conforme** |
| BFF avec client confidentiel et jetons serveur | Client `frais-medicaux-cem-bff`, jetons chiffrés en session. | Code `SessionService` et `TokenCipherService`. | **Conforme** |
| Cookie opaque HttpOnly + CSRF | Cookie aléatoire, hash en base, `CsrfGuard`. | Code `cookie.util.ts`, `csrf.guard.ts`. | **Conforme** |
| Rôles/permissions contrôlés par le backend, pas un rôle par table Prisma | Catalogue central, jointures RBAC. | `permission-catalog.ts`, `authorization.service.ts`. | **Conforme** |
| Schémas `acte` et `facturation` exclus | Aucune permission pour ces schémas. | Catalogue ; aucun changement dans les modules métier. | **Conforme** |
| Groupes = données métier PostgreSQL, pas de synchronisation Keycloak | Table `groupes`, types métier, aucun appel de groupe Keycloak. | `rbac.prisma`, `groupes.service.ts`. | **Conforme** |
| Inscription uniquement sur invitation via fonctionnalités natives Keycloak | `execute-actions-email`, actions natives, `registrationAllowed=false`. | `invitations.service.ts` ; parcours Puppeteer. | **Conforme avec réserve** (bootstrap admin) |
| Keycloakify indépendant de NestJS | Projet autonome `keycloak-theme/`. | `package.json`, build Vite, JAR. | **Conforme** |
| Ne pas modifier `fm-cem-fd` | Aucun changement dans le dépôt frontend. | État Git. | **Conforme** |
| Logo officiel et identité visuelle existante | Logo Caisse d'Épargne, panneau slate/rouge, favicon. | Vérifications Puppeteer desktop/mobile. | **Conforme** |
| Déploiement progressif des gardes ; frontend actuel en auth factice | Gardes backend actives ; frontend non branché. | Aucun changement frontend. | **Partiel** |
| Ignorer le déploiement et les points secondaires | Swagger public, CORS local, domaines non traités. | Documenté comme hors périmètre. | **Hors périmètre** |

---

## 9. Tests et validations exécutés

### 9.1 Qualité et compilation

| Contrôle | Commande | Résultat |
|---|---|---|
| Lint | `npm run lint` | Succès ; aucun warning dans `auth`, `securite`, `utilisateur`. Warnings préexistants hors périmètre (`attestation`, `agent-family`, `plafond`, `agent`). |
| Build | `npm run build` | Succès. |
| Tests utilisateur | `npx vitest run src/modules/utilisateur/utilisateur.service.spec.ts` | 5/5 tests passés. |

### 9.2 Parcours BFF de bout en bout

Scénario rejoué après redémarrage du serveur :

1. `GET /auth/connexion` → redirection Keycloak.
2. Connexion dans Keycloak avec le thème `cem`.
3. `GET /auth/callback` → session créée, cookie `cem_session` émis.
4. `GET /auth/me` → utilisateur, rôles, groupes et **52 permissions**.
5. `GET /auth/csrf` → jeton CSRF.
6. `POST /auth/rafraichir` sans `X-CSRF-Token` → **403**.
7. `POST /auth/rafraichir` avec le jeton → **200**.
8. `GET /utilisateurs` avec session → **200**.
9. `POST /auth/deconnexion` → session révoquée.
10. `GET /auth/me` après déconnexion → **401**.

### 9.3 Parcours d'invitation complet

Scénario Puppeteer avec le thème déployé :

1. Création d'un utilisateur par l'administrateur.
2. Réception de l'e-mail dans Mailpit.
3. Ouverture du lien d'action token.
4. Page de profil Keycloak.
5. Définition du mot de passe.
6. Retour `/auth/registration/complete`.
7. Connexion BFF de l'utilisateur invité.
8. Accès aux endpoints autorisés.

Les comptes de test `theme.test.*` ont ensuite été supprimés de PostgreSQL et de Keycloak. Seul `admin@cem.local` subsiste.

### 9.4 Vérification de la configuration Keycloak

Un script de vérification a confirmé :

- le realm `cem` et ses paramètres de sécurité ;
- le client BFF confidentiel, standard flow, PKCE S256, redirections et origines ;
- le client admin avec service account ;
- l'assignation du scope `kc-admin-api` ;
- l'audience Admin REST dans le jeton du service account.

### 9.5 Instantané des données

| Objet | Valeur |
|---|---|
| Permissions | 52 |
| Rôles | 1 (`ADMIN`, système, actif, 52 permissions) |
| Utilisateurs | 1 (`admin@cem.local`) |
| Invitations | 1 (acceptée) |
| Sessions | 5 (3 révoquées, 2 expirées non encore marquées) |
| Utilisateurs Keycloak | 1 (`admin@cem.local`, e-mail vérifié, actif) |

### 9.6 Vérification du thème déployé

- JAR local : `keycloak-theme/dist_keycloak/keycloak-theme-for-kc-all-other-versions.jar`.
- JAR déployé : `keycloak-dev:/opt/keycloak/providers/keycloak-theme-cem.jar`.
- SHA-256 identique entre les deux.
- Keycloak redémarré et healthy.
- Theme `cem` actif sur le realm.

---

## 10. Fichiers modifiés et créés

### 10.1 État Git

- Branche : `feat/authentification`.
- Commit de base : `2aefc73`.
- Travail découpé en **7 commits thématiques**, chacun accompagné d'une fiche dans `docs/audits/` :

| # | Commit | Fiche d'audit |
|---|---|---|
| 1 | `fix(prisma): restaurer la migration de cause de suppression` | `docs/audits/01-migration-cause-suppression.md` |
| 2 | `feat(securite): ajouter le schéma RBAC et la refonte utilisateur` | `docs/audits/02-schema-rbac.md` |
| 3 | `feat(auth): ajouter le BFF Keycloak et les sessions` | `docs/audits/03-bff-keycloak.md` |
| 4 | `feat(securite): exposer les rôles, groupes et invitations` | `docs/audits/04-rbac-invitations.md` |
| 5 | `feat(utilisateurs): orchestrer les comptes et l'invitation` | `docs/audits/05-utilisateurs.md` |
| 6 | `feat(theme): ajouter le thème Keycloakify CEM` | `docs/audits/06-theme-keycloakify.md` |
| 7 | `docs(auth): consolider l'audit de l'authentification` | `docs/audits/07-audit-global.md` |

- **Aucun push ni nouvelle branche** effectué.
- Le présent document et les fiches `docs/audits/` sont ajoutés par le commit 7.

### 10.2 Fichiers suivis modifiés

| Fichier | Nature |
|---|---|
| `.devcontainer/docker-compose.yml` | Exposition PostgreSQL et services de développement. |
| `.env.example` | Variables Keycloak/BFF/session. |
| `.gitignore` | Exclusion du build du seed. |
| `package.json`, `package-lock.json` | Dépendances `openid-client`, `jose`, etc. |
| `prisma/schema.prisma` | Enregistrement du schéma `securite`. |
| `prisma/models/user/utilisateur.prisma` | Refonte du modèle utilisateur. |
| `prisma/models/personnel/*.prisma` | Alignement des relations/utilisateurs. |
| `prisma/models/identifiant/personne.prisma` | Alignement des relations. |
| `prisma/models/pris_en_charge/*.prisma` | Alignement des relations. |
| `src/app.module.ts` | Modules auth/sécurité. |
| `src/main.ts` | CORS credentials et en-tête CSRF. |
| `src/common/settings/env.validator.ts` | Validation des variables et secrets. |
| `src/modules/utilisateur/*` | Création/invitation, rôles/groupes, profil. |
| `test/facturation/utilisateur.controller.spec.ts` | Adaptation au contrôleur utilisateurs. |

### 10.3 Fichiers créés (hors thème)

| Fichier | Rôle |
|---|---|
| `prisma/models/securite/rbac.prisma` | Modèles RBAC, invitations, sessions. |
| `prisma/migrations/20261202120000_authentification_securite/migration.sql` | Migration du schéma. |
| `prisma/migrations/20261201083329_add_suppresion_cause/migration.sql` | Migration restaurée. |
| `scripts/seed-securite.ts` | Catalogue, rôle ADMIN, bootstrap admin. |
| `scripts/keycloak-setup.sh` | Configuration reproductible du realm. |
| `tsconfig.seed-securite.json` | Build du seed. |
| `src/modules/auth/**` | BFF, OIDC, sessions, cookies, CSRF, chiffrement. |
| `src/modules/securite/**` | RBAC, rôles, permissions, groupes, invitations. |

### 10.4 Thème

`keycloak-theme/` est un projet autonome suivi par Git depuis le commit 6. Ses `node_modules`, `dist` et `dist_keycloak` sont exclus par son `.gitignore` imbriqué ; seuls les sources, le logo, le favicon, la configuration et le README sont versionnés.

---

## 11. Risques résiduels

| # | Risque | Impact | Probabilité | Recommandation | Priorité |
|---|---|---|---|---|---|
| 1 | Frontend toujours sur l'authentification factice | Aucune protection réelle des écrans tant que le frontend n'est pas branché. | Certaine | Brancher `fm-cem-fd` sur `/auth/connexion`, `/auth/me`, `/auth/csrf` et les endpoints protégés. | **P0** |
| 2 | Modules `facturation`, `regles-prise-en-charge`, `plafond` non migrés vers le RBAC | Deux modèles d'autorisation coexistent ; risque d'incohérence et de contournement. | Élevée | Planifier la migration progressive, module par module, avec tests de non-régression. | **P1** |
| 3 | Bootstrap admin via `SECURITE_ADMIN_PASSWORD` | Exception au parcours d'invitation ; secret manipulable. | Moyenne | Utiliser une invitation pour le premier admin ou imposer un changement de mot de passe et supprimer la variable après bootstrap. | **P1** |
| 4 | Absence de tests automatisés auth/RBAC | Régression possible lors des évolutions. | Élevée | Ajouter des tests unitaires (guards, services) et e2e (flux OIDC, CSRF, permissions). | **P1** |
| 5 | Sessions expirées non révoquées immédiatement | Hygiène de données ; accumulation en base. | Certaine | Ajouter un job de nettoyage périodique ou une révocation planifiée. | **P2** |
| 6 | Pas de limitation de débit ni de politique de verrouillage vérifiée | Risque de force brute ou d'abus. | Moyenne | Configurer le brute-force detection Keycloak et un rate limit sur `/auth/*`. | **P1** |
| 7 | Pas de MFA | Compromission de mot de passe plus facile. | Moyenne | Décider d'une politique MFA (TOTP) pour les administrateurs au minimum. | **P1** |
| 8 | Clé de chiffrement unique, pas de rotation | Rotation impossible sans invalider toutes les sessions. | Faible | Prévoir un identifiant de clé et une procédure de rotation. | **P2** |
| 9 | Pas d'audit trail des changements RBAC | Difficile de tracer qui a accordé quelle permission. | Moyenne | Journaliser les mutations rôles/groupes/permissions dans une table d'audit. | **P2** |
| 10 | Keycloak en mode développement | Bootstrap admin, pas de TLS, pas de base externe, sauvegardes absentes. | Certaine en production | Prévoir un déploiement Keycloak production (TLS, base dédiée, secrets, sauvegardes). | **P1** |
| 11 | Swagger public | Exposition de la surface API. | Faible | Restreindre `/docs` en production. | **P3** |
| 12 | `puppeteer` en dépendance de production | Image plus lourde, surface d'installation. | Faible | Déplacer vers `devDependencies` si non utilisé au runtime. | **P3** |
| 13 | CORS limité à une origine locale | Bloque un déploiement multi-origine. | Faible | Rendre la liste d'origines configurable par environnement. | **P3** |

---

## 12. Recommandations

### 12.1 Avant fusion

1. **Écrire les tests manquants** : `CsrfGuard`, `SessionAuthGuard`, `PermissionsGuard`, `AuthService`, `AuthorizationService`, `InvitationsService`, et un e2e du flux BFF.
2. **Statuer sur le bootstrap admin** : documenter l'exception ou la supprimer au profit d'une invitation.
3. **Vérifier le diff final** : aucun changement dans `facturation`, `regles-prise-en-charge`, `plafond` ; seul le test utilisateur historique a été adapté.
4. **Relire les 7 fiches d'audit** et vérifier la cohérence avec le code commité.
5. **Ne pas committer** les secrets, mots de passe de test, `dist-seed-securite` ni les données locales.

### 12.2 Avant mise en production

1. **Brancher le frontend** sur le BFF et retirer l'authentification factice.
2. **Migrer progressivement les modules métier** vers le RBAC, en commençant par les lectures, puis les mutations sensibles.
3. **Durcir Keycloak** : TLS, base PostgreSQL dédiée, `start` (et non `start-dev`), secrets, sauvegardes, politique de mot de passe, brute-force detection, MFA admin.
4. **Configurer un vrai SMTP** et vérifier la délivrabilité des invitations.
5. **Ajouter un rate limit** sur `/auth/*` et les endpoints d'invitation.
6. **Mettre en place un audit trail** des changements de rôles, permissions et groupes.
7. **Prévoir la rotation** de `SESSION_ENCRYPTION_KEY` et des secrets clients.
8. **Ajouter un job de nettoyage** des sessions expirées et des invitations expirées.
9. **Restreindre Swagger** et ajuster CORS par environnement.
10. **Superviser** les échecs d'authentification, les échecs d'envoi d'invitation et la santé Keycloak.

### 12.3 Dette technique acceptée

- `Utilisateur.role` reste présent pour le module facturation historique ; il est dérivé des rôles RBAC lors des affectations.
- Les modules métier conservent leur contrôle d'accès historique jusqu'à leur migration.
- Le frontend n'est pas encore branché ; la livraison backend est donc une étape intermédiaire.

---

## 13. Reproductibilité

### 13.1 Prérequis

- Node.js et npm ;
- PostgreSQL accessible (conteneur de développement) ;
- Keycloak 26.8.2 ;
- Mailpit pour les e-mails de développement.

### 13.2 Séquence

```bash
# 1. Dépendances
npm install

# 2. Variables d'environnement
cp .env.example .env
# Renseigner les secrets Keycloak, la clé de session et les URLs.

# 3. Base de données
node ./node_modules/prisma/build/index.js migrate deploy

# 4. Seed RBAC + admin
npm run seed:securite

# 5. Keycloak (realm, clients, thème, locale)
docker cp scripts/keycloak-setup.sh keycloak-dev:/tmp/keycloak-setup.sh
docker exec \
  -e BFF_SECRET="$KEYCLOAK_BFF_CLIENT_SECRET" \
  -e ADMIN_SECRET="$KEYCLOAK_ADMIN_CLIENT_SECRET" \
  keycloak-dev sh /tmp/keycloak-setup.sh

# 6. Thème (build + déploiement)
cd keycloak-theme
npm install
npm run build-keycloak-theme
docker cp dist_keycloak/keycloak-theme-for-kc-all-other-versions.jar \
  keycloak-dev:/opt/keycloak/providers/keycloak-theme-cem.jar
docker restart keycloak-dev

# 7. Backend
npm run start:dev
```

### 13.3 Vérifications rapides

```bash
npm run lint
npm run build
npx vitest run src/modules/utilisateur/utilisateur.service.spec.ts
```

Puis :

- ouvrir `http://localhost:3000/auth/connexion` ;
- vérifier la redirection Keycloak et le thème `cem` ;
- après connexion, appeler `GET /auth/me` avec le cookie de session ;
- vérifier la présence des 52 permissions pour `ADMIN` ;
- tester une mutation sans `X-CSRF-Token` (attendu : `403`), puis avec le jeton (attendu : `200`).

---

## 14. Conclusion

L'implémentation livrée couvre le cœur du besoin : **Keycloak pour les identités**, **BFF pour la confidentialité des jetons**, **RBAC backend pour les autorisations**, **invitation native pour l'inscription**, et **thème Keycloakify fidèle à l'identité CEM**.

Les contrôles de sécurité essentiels sont en place et ont été vérifiés de bout en bout : PKCE S256, `state`/`nonce`, cookie opaque HttpOnly, chiffrement AES-256-GCM des jetons, CSRF, rotation des refresh tokens, révocation, refus des comptes non provisionnés ou désactivés, et permissions calculées en base.

Les réserves sont clairement identifiées : le frontend n'est pas encore branché, les modules métier historiques ne sont pas migrés, les tests automatisés du noyau auth/RBAC restent à écrire, et le bootstrap administrateur constitue une exception à encadrer. Ces points sont des étapes de poursuite, non des blocages de l'architecture retenue.

**Verdict :** architecture conforme aux exigences validées, implémentation fonctionnelle et vérifiée, découpée en 7 commits thématiques prêts pour la revue. La fusion reste conditionnée à l'écriture des tests automatisés du noyau auth/RBAC et à l'encadrement du bootstrap administrateur.

---

*Document mis à jour le 6 décembre 2026. Les constats techniques reflètent l'état de la branche `feat/authentification` après les 7 commits thématiques, sans push.*
