# Audit — BFF Keycloak, sessions et socle RBAC

**Commit associé :** `feat(auth): ajouter le BFF Keycloak et les sessions`
**Date :** 5 décembre 2026
**Périmètre :** `src/modules/auth/`, `src/modules/securite/authorization/`, catalogue de permissions, configuration d'environnement et CORS
**Statut :** prêt à être commité

---

## 1. Objectif

Mettre en place un **Backend For Frontend** qui :

- délègue l'authentification à Keycloak via **Authorization Code + PKCE S256** ;
- garde les jetons côté serveur et n'expose au navigateur qu'un cookie de session opaque ;
- protège les mutations par un jeton **CSRF** ;
- fournit le socle de vérification des permissions backend.

Ce commit pose les fondations : le câblage final des modules dans `AppModule` est réalisé dans le commit « utilisateurs », une fois tous les modules disponibles.

---

## 2. Tâches réalisées

### 2.1 Flux OIDC et BFF

- `AuthController` : endpoints `GET /auth/connexion`, `GET /auth/connexion-url`, `GET /auth/callback`, `GET /auth/registration/complete`, `GET /auth/me`, `POST /auth/rafraichir`, `POST /auth/deconnexion`, `GET /auth/csrf`.
- `AuthService` :
  - génération de `state`, `nonce`, `code_verifier` et `code_challenge` S256 ;
  - transaction de connexion chiffrée en JWE (`dir` + `A256GCM`, 10 minutes) ;
  - validation du `state`, du `nonce` et de la signature via `openid-client` ;
  - échange du code avec le client confidentiel ;
  - liaison de l'identité Keycloak au compte local par `keycloakId`, puis par e-mail vérifié ;
  - refus des comptes non provisionnés, inactifs ou déjà liés à une autre identité ;
  - protection contre les redirections ouvertes (`returnTo` interne uniquement).
- `KeycloakOidcService` : découverte OIDC, URL d'autorisation, échange de code, rafraîchissement, révocation, URL de déconnexion.
- `KeycloakAdminService` : authentification service account, création/mise à jour/désactivation d'utilisateurs, envoi d'e-mails d'actions, fermeture de sessions.

### 2.2 Sessions et cookies

- `SessionService` :
  - cookie opaque aléatoire ; seul son hash SHA-256 est stocké comme identifiant ;
  - jetons access/refresh/ID chiffrés en **AES-256-GCM** ;
  - expiration d'inactivité (30 min par défaut) et expiration absolue (15 jours par défaut) ;
  - rafraîchissement automatique 60 secondes avant expiration de l'access token ;
  - rotation du refresh token ;
  - révocation à la déconnexion, à la désactivation ou en cas de session invalide ;
  - révocation paresseuse des sessions expirées.
- `cookie.util.ts` : cookie de session `HttpOnly`, `SameSite=Lax`, `Secure` configurable, `Path=/` ; cookie de transaction limité à `/auth`.
- `TokenCipherService` : chiffrement AES-256-GCM, IV aléatoire, tag d'authentification, comparaison en temps constant pour le CSRF.
- `SessionAuthGuard` et `CsrfGuard` : authentification par cookie, contrôle CSRF sur les méthodes non idempotentes.

### 2.3 Socle RBAC

- `AuthorizationService` : chargement de l'utilisateur authentifié avec ses rôles directs actifs et les rôles actifs de ses groupes actifs.
- `PermissionsGuard` : vérification des permissions exigées par `@RequiertPermissions(...)`.
- `permission-catalog.ts` : catalogue versionné de **52 permissions**, sans permission pour les schémas `acte` et `facturation`.
- `SecuriteCoreModule` : exporte `AuthorizationService` sans dépendre du module de gestion RBAC complet.

### 2.4 Configuration

- `env.validator.ts` : URLs, secrets Keycloak, TTL de session, clé de chiffrement 32 octets, rejet des secrets de développement en production.
- `main.ts` : CORS limité au frontend, `credentials: true`, en-tête `X-CSRF-Token` autorisé.
- `package.json` / `package-lock.json` : ajout de `jose` et `openid-client`.
- `.env.example` : documentation des variables Keycloak, BFF et session.

---

## 3. Méthode et choix techniques

- **PKCE S256 obligatoire** : le `code_verifier` reste côté serveur, dans le cookie de transaction chiffré. Aucun flux Implicit ni Direct Access Grants.
- **Client confidentiel** : le secret BFF n'est jamais exposé au navigateur.
- **Cookie opaque** : le navigateur ne voit jamais les jetons. La session est identifiée par un hash, ce qui limite l'impact d'une fuite de la base.
- **Chiffrement au repos** : les jetons sont chiffrés individuellement avec AES-256-GCM ; le CSRF est également chiffré et comparé en temps constant.
- **Rotation et révocation** : le refresh token Keycloak est à usage unique (`refreshTokenMaxReuse=0`) et les sessions locales sont révoquées explicitement.
- **Liaison progressive** : `keycloakId` peut être null pour un compte pré-provisionné ; la première connexion le renseigne après vérification de l'e-mail.
- **Principe du moindre privilège** : le guard exige **toutes** les permissions déclarées sur la route ; l'absence d'authentification renvoie `401`, l'absence de permission `403`.
- **Séparation des clients Keycloak** : le BFF utilise un client de flux standard ; l'administration utilise un client service account distinct.

---

## 4. Fichiers concernés

| Fichier / dossier | Nature |
|---|---|
| `src/modules/auth/auth.controller.ts` | Endpoints du BFF. |
| `src/modules/auth/auth.service.ts` | Flux OIDC, liaison de compte, déconnexion. |
| `src/modules/auth/auth.module.ts` | Assemblage du module. |
| `src/modules/auth/auth.types.ts` | Types du contexte authentifié. |
| `src/modules/auth/crypto/token-cipher.service.ts` | Chiffrement AES-256-GCM. |
| `src/modules/auth/decorators/auth-courante.decorator.ts` | Injection du contexte. |
| `src/modules/auth/dtos/auth.dto.ts` | Contrats de réponse. |
| `src/modules/auth/guards/csrf.guard.ts` | Protection CSRF. |
| `src/modules/auth/guards/session-auth.guard.ts` | Validation de session. |
| `src/modules/auth/keycloak/keycloak-admin.service.ts` | Admin REST Keycloak. |
| `src/modules/auth/keycloak/keycloak-oidc.service.ts` | OIDC. |
| `src/modules/auth/session/cookie.util.ts` | Cookies. |
| `src/modules/auth/session/session.service.ts` | Sessions et jetons. |
| `src/modules/securite/authorization/` | Guard, décorateur, service d'autorisation. |
| `src/modules/securite/permissions/permission-catalog.ts` | Catalogue des 52 permissions. |
| `src/modules/securite/securite-core.module.ts` | Module noyau RBAC. |
| `src/common/settings/env.validator.ts` | Validation des variables. |
| `src/main.ts` | CORS credentials. |
| `package.json`, `package-lock.json` | Dépendances `jose`, `openid-client`. |
| `.env.example` | Variables d'environnement. |

---

## 5. Vérifications

- `npm run build` : **succès**.
- `npm run lint` : **aucun warning dans `auth`, `securite` et `utilisateur`** ; warnings préexistants hors périmètre.
- Parcours BFF de bout en bout :
  1. redirection vers Keycloak ;
  2. callback et création de session ;
  3. `GET /auth/me` avec **52 permissions** pour `ADMIN` ;
  4. `POST /auth/rafraichir` sans CSRF → **403** ;
  5. `POST /auth/rafraichir` avec CSRF → **200** ;
  6. `GET /utilisateurs` → **200** ;
  7. déconnexion → `GET /auth/me` → **401**.
- Vérification de la configuration Keycloak : PKCE S256, pas de Direct Access Grants, pas d'Implicit.

---

## 6. Améliorations possibles

1. **Tests automatisés** : ajouter des tests unitaires pour `AuthService`, `SessionService`, `CsrfGuard`, `SessionAuthGuard` et `PermissionsGuard`, ainsi qu'un e2e du flux complet.
2. **Limitation de débit** : protéger `/auth/*` contre les tentatives répétées et les abus.
3. **Rotation de la clé de session** : prévoir un identifiant de clé (`kid`) et une procédure de rotation sans invalider toutes les sessions.
4. **Nettoyage planifié** : job périodique pour les sessions expirées et les invitations expirées.
5. **MFA** : exiger TOTP pour les administrateurs au minimum.
6. **Audit trail** : journaliser les connexions, déconnexions et changements de permissions.
7. **Tests de charge** : vérifier le comportement du rafraîchissement sous concurrence.
8. **Documentation OpenAPI** : préciser les schémas de cookies et les codes d'erreur du flux.

---

## 7. Conclusion

Le BFF fournit une base solide : jetons jamais exposés, sessions révocables, CSRF, PKCE et RBAC backend. Les principaux points à compléter avant production sont les tests automatisés, la limitation de débit et la rotation des secrets.
