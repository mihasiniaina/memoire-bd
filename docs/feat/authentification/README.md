# Fonctionnalité « authentification » : récapitulatif des modifications

Ce dossier résume ce qui a été livré pour l'authentification et les droits :

- connexion déléguée à Keycloak ;
- sessions côté serveur (BFF) ;
- rôles, groupes et permissions (RBAC) ;
- invitation des utilisateurs ;
- thème de connexion ;
- vérification des jetons à chaque requête ;
- branchement du frontend.

Il remplace `docs/BFF.md` : l'explication du BFF est reprise intégralement au § 4.

## 1. Commits, dans l'ordre

| Commit | Dépôt | Date | Objet |
|---|---|---|---|
| `e22f9d3` | bd | 06/12/2026 | Schéma RBAC et refonte du modèle `Utilisateur` |
| `ede6bfb` | bd | 06/12/2026 | BFF Keycloak, sessions, CSRF et socle des permissions |
| `296bec4` | bd | 06/12/2026 | API des rôles, groupes, permissions et invitations ; seed et script Keycloak |
| `b73e441` | bd | 06/12/2026 | Orchestration des comptes utilisateurs et de l'invitation |
| `e6dbcf6` | bd | 06/12/2026 | Thème de connexion Keycloakify CEM |
| `73676eb` | bd | 06/12/2026 | Audit consolidé de l'authentification (`AUDIT_AUTHENTIFICATION.md`) |
| `805a9d2` | bd | 10/12/2026 | Redirections de déconnexion Keycloak restreintes |
| `1fbd735` | bd | 14/12/2026 | Vérification des jetons d'accès contre le JWKS Keycloak |
| `fd17d7d` | bd | 14/12/2026 | Middleware d'authentification et rafraîchissement sûr des jetons |
| `0d24b29` | bd | 14/12/2026 | Tests du vérificateur de jetons stabilisés |
| `07e9c72` | bd | 14/12/2026 | Documentation du BFF (`docs/BFF.md`, reprise ici) |
| `872d522` | fd | 14/12/2026 | Frontend branché sur l'authentification du BFF |

La fonctionnalité « audite » (`docs/feat/audite`) s'appuie sur ces commits : l'auteur d'une mutation vient du jeton vérifié.

---

## 2. Détail des commits

### `e22f9d3` feat(securite): ajouter le schéma RBAC et la refonte utilisateur

- **Schéma `securite`** :
  - rôles, permissions, groupes (types `POSTE`, `SERVICE`, `DIRECTION`, `AGENCE`, `AUTRE`) ;
  - tables de liaison ;
  - invitations et sessions.
- **`Utilisateur` devient un compte local lié à une identité Keycloak** :
  - ajout de `keycloakId` (unique, nullable pour pré-provisionner le compte), `actif` et des dates ;
  - `username` et `mot_de_passe` supprimés : Keycloak est la seule source des identifiants.
- **Champ `role` conservé** pour le module facturation historique, dérivé des rôles RBAC.
- Migration `20261202120000_authentification_securite`.

### `ede6bfb` feat(auth): ajouter le BFF Keycloak et les sessions

- **Routes `/auth`** : connexion, callback, `me`, `csrf`, rafraîchissement, déconnexion, retour d'invitation.
- **Flux OIDC** : Authorization Code + PKCE S256.
  - `state`, `nonce` et `code_verifier` sont chiffrés dans un cookie de transaction de 10 min.
  - Le retour (`retour`) n'accepte qu'un chemin interne.
- **Liaison du compte** : d'abord par `keycloakId`, sinon par e-mail vérifié. Les comptes non provisionnés, inactifs ou déjà liés sont refusés.
- **Sessions** :
  - cookie opaque, dont seule l'empreinte SHA-256 est stockée en base ;
  - jetons chiffrés en AES-256-GCM ;
  - expiration après 30 min d'inactivité, et au plus tard après 15 jours ;
  - rotation du refresh token.
- **Guards** : `SessionAuthGuard` et `CsrfGuard` (jeton CSRF comparé en temps constant).
- **Socle des permissions** : `AuthorizationService` (rôles directs et rôles des groupes), `PermissionsGuard`, catalogue versionné de permissions.
- **Configuration** : validation des variables d'environnement. En production, le démarrage échoue si un secret a encore sa valeur par défaut.

### `296bec4` feat(securite): exposer les rôles, groupes et invitations

- API `/roles`, `/groupes`, `/permissions` (lecture seule) et `/invitations` (suivi, renvoi, annulation).
- **Rôles système protégés** : ni désactivation, ni modification, ni suppression. Un rôle ou un groupe encore utilisé ne peut pas être supprimé (409).
- **Remplacement atomique** des permissions d'un rôle, et des rôles et membres d'un groupe.
- `scripts/seed-securite.ts` : synchronise le catalogue de permissions et les rôles de base.
- `scripts/keycloak-setup.sh` : configure le realm, le client BFF et le compte de service. Il peut être relancé sans effet de bord.

### `b73e441` feat(utilisateurs): orchestrer les comptes et l'invitation

- **Création d'un utilisateur** :
  1. l'identité Keycloak est créée d'abord ;
  2. le compte local est créé ensuite ;
  3. l'invitation Keycloak native est envoyée : vérification de l'e-mail, profil, choix du mot de passe.
- **Aucun mot de passe** n'est saisi par l'administrateur.
- **Compensation** :
  - si la création locale échoue, l'identité Keycloak est supprimée ;
  - si une modification locale échoue, les anciennes valeurs Keycloak sont restaurées.
- **Désactivation** : elle ferme les sessions Keycloak et les sessions BFF.
- Chaque route `/utilisateurs` exige sa permission (`utilisateurs.lire`, `utilisateurs.inviter`…).

### `e6dbcf6` feat(theme): ajouter le thème Keycloakify CEM

- Projet autonome `keycloak-theme/`, avec la charte de la Caisse d'Épargne Madagascar.
- Il couvre les pages de connexion, d'invitation (profil, mot de passe), de vérification d'e-mail et d'information.
- Il est construit en JAR et déployé dans Keycloak (thème `cem`).

### `73676eb` docs(auth): consolider l'audit de l'authentification

- `AUDIT_AUTHENTIFICATION.md`, à la racine du dépôt : audit global des choix de sécurité, des risques et des actions restantes.

### `805a9d2` fix: restrict Keycloak logout redirects

- Le script Keycloak n'autorise plus, après déconnexion, que les adresses du frontend.

### `1fbd735` feat(auth): verify access tokens against Keycloak JWKS

- **Avant ce commit**, un jeton était jugé valide sur la seule date d'expiration enregistrée en base.
- **Désormais**, `TokenVerifierService` vérifie à chaque fois :
  - la signature, contre le JWKS Keycloak ;
  - les algorithmes autorisés (`RS256`, `PS256`, `ES256`) ;
  - l'émetteur (`iss`), le client (`azp`) et le sujet (`sub`, qui doit être celui de la session) ;
  - les dates `exp`, `nbf` et `iat`, avec 30 s de tolérance d'horloge.
- **Distinction des erreurs** : un jeton rejeté donne 401 ; un JWKS injoignable donne 502, sans révoquer la session.

### `fd17d7d` feat(auth): add token auth middleware with safe refresh handling

- **`TokenAuthMiddleware`** identifie l'utilisateur à chaque requête et place le contexte dans `req.auth`. Il ne bloque jamais une requête : ce sont les guards qui décident.
- **Rafraîchissement** :
  - il a lieu 60 s avant l'expiration du jeton ;
  - un seul rafraîchissement est lancé par session, même pour des requêtes simultanées ;
  - le nouveau jeton est vérifié avant d'être enregistré.
- **Révocation** : seulement si Keycloak refuse le refresh token (`invalid_grant`). Une panne de Keycloak renvoie 502 et conserve la session.

### `0d24b29` test(auth): make JWKS source overridable to stabilize verifier tests

- Le mock du module `jose` était instable : selon l'exécution, les tests appelaient le vrai JWKS.
- La source des clés est maintenant créée dans une méthode que le test remplace par un JWKS local. Les tests ne dépendent plus du réseau.

### `07e9c72` docs(auth): explain the BFF architecture and request flow

- `docs/BFF.md` : son contenu est désormais au § 4 de ce document.

### `872d522` (memoire-fd) feat(auth): connect frontend to the BFF authentication

- **Requêtes** : tous les clients API envoient le cookie (`credentials: "include"`) et ajoutent `X-CSRF-Token` hors GET, HEAD et OPTIONS.
- **Connexion** : la page `/connexion` navigue vers `/auth/connexion?retour=…` et affiche l'erreur éventuelle du callback.
- **Session** : `RequireAuth` protège les pages. Sur un 401, la session est vidée et l'utilisateur revient à la page de connexion.
- **Déconnexion** : le frontend appelle le BFF, puis ouvre l'URL de fin de session Keycloak.
- **Profil** : `User`, `Role` et `Group` sont alignés sur `/auth/me`. `hasPermission` et `RequirePermission` sont disponibles.

---

## 3. Démarche suivie pour le BFF

1. **Choix du modèle** : jetons côté serveur (BFF) plutôt que dans le navigateur. Les données sont médicales, et une faille XSS ne doit pas permettre de voler un jeton réutilisable (voir § 4.2).
2. **Séparer identité et droits** :
   - Keycloak porte l'identité, le mot de passe et la session SSO ;
   - le backend porte les rôles, les groupes et les permissions (`e22f9d3`, `296bec4`).
   Les droits restent versionnés avec le code, sans dépendre de la configuration Keycloak.
3. **Poser le BFF** (`ede6bfb`) :
   - flux OIDC avec PKCE ;
   - sessions chiffrées en base ;
   - cookie opaque ;
   - CSRF sur les mutations.
4. **Provisionner les comptes** (`b73e441`) : le compte local existe avant la première connexion, puis l'invitation Keycloak laisse l'utilisateur choisir son mot de passe. Le thème (`e6dbcf6`) donne à ces pages l'identité CEM.
5. **Auditer** (`73676eb`, `805a9d2`) : revue globale, et correction des redirections de déconnexion.
6. **Durcir la vérification** (`1fbd735`, `fd17d7d`, `0d24b29`) :
   - signature JWKS à chaque requête ;
   - middleware qui identifie sans bloquer ;
   - rafraîchissement unique et sûr ;
   - révocation seulement quand Keycloak la justifie.
7. **Brancher le frontend** (`872d522`) en respectant les quatre règles du § 4.11.
8. **Réutiliser** : la journalisation (`docs/feat/audite`) prend l'auteur des mutations dans le contexte posé par le middleware. Les demandes de suppression (`docs/feat/soft-delete`) s'appuient sur les permissions du BFF.

---

## 4. Le BFF expliqué

### 4.1 Le BFF en une phrase

Le **BFF** est le backend NestJS qui se charge **de la connexion à la place du
navigateur**. Il discute avec Keycloak, conserve les jetons OAuth chez lui et
ne remet au navigateur qu'un simple **cookie de session**.

> **Analogie** : à un vestiaire, vous laissez votre manteau (les jetons) et on
> vous donne un ticket numéroté (le cookie). Le ticket seul n'a aucune valeur
> en dehors du vestiaire. C'est le vestiaire (le BFF) qui garde le manteau et
> le rend quand c'est nécessaire.

### 4.2 Pourquoi un BFF ?

Une application web qui utilise OAuth 2.0 peut fonctionner de deux façons :

| | Sans BFF (jetons dans le navigateur) | **Avec BFF (notre choix)** |
|---|---|---|
| Où sont les jetons OAuth ? | Dans le JavaScript du navigateur | **Sur le serveur, chiffrés en base** |
| Ce que reçoit le navigateur | `access_token`, `refresh_token` | Un cookie `httpOnly` opaque (`cem_session`) |
| Si une faille XSS existe | Les jetons peuvent être volés et réutilisés ailleurs | Le cookie est illisible par JavaScript : aucun jeton à voler |
| Rafraîchissement des jetons | Programmé dans le frontend | Fait automatiquement par le serveur |
| Secret du client Keycloak | Impossible à garder (le code est public) | Gardé côté serveur (client « confidentiel ») |
| Complexité du frontend | Élevée | Faible : envoyer le cookie et le jeton CSRF |

C'est la pratique recommandée par le guide de l'IETF « OAuth 2.0 for
Browser-Based Applications » pour les applications web qui manipulent des
données sensibles, ce qui est le cas des données médicales.

### 4.3 Les acteurs

```
┌──────────────┐     cookie cem_session      ┌──────────────────┐   OAuth 2.0 / OIDC   ┌────────────┐
│  Navigateur  │ ──────────────────────────▶ │   BFF (NestJS)   │ ───────────────────▶ │  Keycloak  │
│ React :5173  │ ◀────────────────────────── │      :3000       │ ◀─────────────────── │   :8080    │
└──────────────┘   JSON + jeton CSRF         └────────┬─────────┘   jetons (JWT)       └────────────┘
                                                      │
                                                      ▼
                                             ┌──────────────────┐
                                             │   PostgreSQL     │
                                             │ table `sessions` │  ← jetons chiffrés AES-256-GCM
                                             └──────────────────┘
```

| Acteur | Rôle |
|---|---|
| **Frontend** (`memoire-fd`) | Affiche l'application. Ne voit jamais un jeton OAuth. |
| **BFF** (`memoire-bd`, module `auth`) | Mène la connexion, stocke et rafraîchit les jetons, vérifie chaque requête. |
| **Keycloak** (realm `cem`, client `frais-medicaux-cem-bff`) | Fournisseur d'identité : authentifie l'utilisateur et émet les jetons. |
| **PostgreSQL** (`securite.sessions`) | Conserve les sessions et les jetons chiffrés. |

### 4.4 Les trois éléments que manipule le navigateur

| Élément | Contenu | Protection |
|---|---|---|
| Cookie `cem_session` | Valeur aléatoire. En base, on ne stocke que son empreinte SHA-256. | `httpOnly`, `SameSite=Lax`, `Secure` en production |
| Cookie `cem_connexion` | Transaction de connexion chiffrée (`state`, `nonce`, `code_verifier` PKCE, page de retour) | `httpOnly`, chemin limité à `/auth`, durée 10 min |
| Jeton CSRF | Renvoyé par `GET /auth/me`, à renvoyer dans l'en-tête `X-CSRF-Token` | Gardé en mémoire par le frontend, exigé pour toute mutation |

### 4.5 Comment se déroule une connexion

```mermaid
sequenceDiagram
    autonumber
    actor U as Utilisateur
    participant F as Frontend
    participant B as BFF
    participant K as Keycloak
    participant DB as PostgreSQL

    U->>F: Ouvre /agents (non connecté)
    F->>B: GET /auth/me
    B-->>F: 401
    F->>U: Page /connexion
    U->>F: Clic « Se connecter »
    F->>B: Navigation vers GET /auth/connexion?retour=/agents
    Note over B: Génère state, nonce et code PKCE,<br/>puis les chiffre dans le cookie cem_connexion
    B-->>U: 302 vers Keycloak (code_challenge S256)
    U->>K: Saisit identifiant et mot de passe
    K-->>U: 302 vers /auth/callback?code=…&state=…
    U->>B: GET /auth/callback
    B->>K: Échange du code + code_verifier + secret client
    K-->>B: access_token, refresh_token, id_token
    B->>DB: Crée la session (jetons chiffrés)
    B-->>U: Cookie cem_session + 302 vers FRONTEND/agents
    F->>B: GET /auth/me (cookie)
    B-->>F: Utilisateur, rôles, permissions, csrfToken
```

Points clés :

- **PKCE** (`code_challenge` / `code_verifier`) : un code d'autorisation
  intercepté est inutilisable sans le `code_verifier`, qui n'a jamais quitté le BFF.
- **state** et **nonce** protègent contre la falsification de requête au callback
  et contre le rejeu de l'`id_token`.
- **retour** n'accepte qu'un chemin relatif (`/…`, jamais `//…`), pour éviter de
  rediriger l'utilisateur vers un site externe.
- En cas d'échec, le BFF redirige vers `FRONTEND/?erreur=authentification` et la
  page de connexion affiche un message.

### 4.6 Ce qui se passe à chaque requête

Chaque appel à l'API traverse cette chaîne (`AppModule`) :

```
Requête + cookie cem_session
 1. ClsMiddleware          ouvre un contexte propre à la requête (nestjs-cls)
 2. TokenAuthMiddleware    retrouve la session à partir de l'empreinte du cookie
                           ├─ session révoquée ou expirée  → requête traitée comme anonyme
                           ├─ access_token expiré dans moins de 60 s → rafraîchissement (§ 4.7)
                           └─ vérifie le jeton : signature JWKS, émetteur, client, sujet, expiration
                           → req.auth = { utilisateur, permissions, csrfToken, jeton }
 3. AuditActorMiddleware   place l'id de l'utilisateur dans le contexte CLS
 4. Guards                 MutationAuthGuard (global) : POST/PUT/PATCH/DELETE
                           → session obligatoire (401) et X-CSRF-Token valide (403)
                           SessionAuthGuard / PermissionsGuard selon la route
 5. Contrôleur → Prisma    createdBy / updatedBy renseignés depuis le contexte CLS
```

Le middleware **ne bloque jamais** une requête : il se contente d'identifier
l'utilisateur. Ce sont les guards qui décident d'autoriser ou de refuser. Les
pages publiques (`/auth/connexion`, `/auth/callback`) restent donc accessibles.

### 4.7 Le rafraîchissement des jetons

Un `access_token` Keycloak a une courte durée de vie. Le BFF le renouvelle **sans
que l'utilisateur s'en aperçoive** :

1. Si le jeton expire dans moins de 60 s, le BFF appelle Keycloak avec le
   `refresh_token` (`grant_type=refresh_token`).
2. Keycloak renvoie un nouveau couple de jetons. L'ancien `refresh_token`
   devient inutilisable : c'est la **rotation**.
3. Le nouveau jeton est vérifié, puis enregistré chiffré dans la session.

**Requêtes simultanées** : si trois requêtes arrivent ensemble avec un jeton
expiré, un seul rafraîchissement est lancé et les trois en partagent le
résultat. Sans cela, deux appels réutiliseraient le même `refresh_token`, ce que
la rotation interdit, et la session serait perdue.

**En cas d'échec** :

| Situation | Réaction |
|---|---|
| Keycloak refuse (`invalid_grant` : session SSO expirée ou révoquée) | Session révoquée, cookie effacé, 401, retour à la page de connexion |
| Keycloak injoignable | 502, **la session est conservée** et la requête suivante réessaie |

### 4.8 Durées de vie

| Paramètre | Valeur par défaut | Effet |
|---|---|---|
| `SESSION_IDLE_TTL_SECONDS` | 30 min | Sans activité, la session expire |
| `SESSION_ABSOLUTE_TTL_SECONDS` | 15 jours | Durée maximale, même avec activité |
| Expiration du refresh token Keycloak | réglée dans Keycloak | L'inactivité est plafonnée à cette valeur |
| Cookie de transaction | 10 min | Délai pour terminer la connexion |

### 4.9 La déconnexion

1. Le frontend appelle `POST /auth/deconnexion` (avec le cookie et le jeton CSRF).
2. Le BFF révoque le `refresh_token` auprès de Keycloak, marque la session
   révoquée en base et efface le cookie.
3. Il renvoie l'URL de fin de session Keycloak. Le frontend y redirige le
   navigateur pour fermer aussi la session **SSO**. Sans cette étape, un nouveau
   clic sur « Se connecter » reconnecterait l'utilisateur sans lui demander son
   mot de passe.

### 4.10 Les routes du BFF

| Route | Méthode | Rôle |
|---|---|---|
| `/auth/connexion?retour=` | GET | Démarre la connexion (redirection vers Keycloak) |
| `/auth/connexion-url?retour=` | GET | Variante qui renvoie l'URL au lieu de rediriger |
| `/auth/callback` | GET | Retour de Keycloak, création de la session |
| `/auth/me` | GET | Utilisateur courant, rôles, groupes, permissions, jeton CSRF |
| `/auth/csrf` | GET | Jeton CSRF seul |
| `/auth/rafraichir` | POST | Force un rafraîchissement |
| `/auth/deconnexion` | POST | Déconnexion BFF puis URL de déconnexion SSO |
| `/auth/registration/complete` | GET | Retour après une invitation Keycloak |

### 4.11 Ce que doit faire le frontend

Le BFF simplifie le frontend à quatre règles :

1. Envoyer le cookie à chaque requête : `credentials: "include"`.
2. Après `GET /auth/me`, mémoriser `csrfToken` et l'envoyer dans `X-CSRF-Token`
   pour chaque POST, PUT, PATCH et DELETE.
3. Pour se connecter, **naviguer** vers `/auth/connexion` (et non faire un `fetch`).
4. Sur un 401, considérer l'utilisateur comme déconnecté.

Dans `memoire-fd`, ces règles sont mises en œuvre par
`src/shared/infrastructure/http/api.ts` et la feature `src/features/auth/`.

### 4.12 Configuration

| Variable (backend) | Exemple | Rôle |
|---|---|---|
| `KEYCLOAK_URL`, `KEYCLOAK_REALM` | `http://localhost:8080`, `cem` | Adresse du fournisseur d'identité |
| `KEYCLOAK_BFF_CLIENT_ID` / `_SECRET` | `frais-medicaux-cem-bff` / *secret* | Client confidentiel du BFF |
| `APP_BASE_URL` | `http://localhost:3000` | URL du BFF (callback `/auth/callback`) |
| `FRONTEND_BASE_URL` | `http://localhost:5173` | Origine autorisée par CORS et destination des redirections |
| `SESSION_ENCRYPTION_KEY` | clé de 32 octets en base64 | Chiffrement des jetons en base |
| `SESSION_COOKIE_SECURE` | `true` en production | Cookie transmis uniquement en HTTPS |

En production, le démarrage échoue si les secrets ont encore leur valeur par
défaut.

### 4.13 Où trouver le code

| Responsabilité | Fichier |
|---|---|
| Routes `/auth` | `src/modules/auth/auth.controller.ts` |
| Connexion, callback, liaison des comptes | `src/modules/auth/auth.service.ts` |
| Dialogue OIDC avec Keycloak | `src/modules/auth/keycloak/keycloak-oidc.service.ts` |
| Vérification des jetons | `src/modules/auth/keycloak/token-verifier.service.ts` |
| Sessions, rafraîchissement, révocation | `src/modules/auth/session/session.service.ts` |
| Cookies | `src/modules/auth/session/cookie.util.ts` |
| Chiffrement et empreintes | `src/modules/auth/crypto/token-cipher.service.ts` |
| Middleware par requête | `src/modules/auth/middlewares/token-auth.middleware.ts` |
| Guards | `src/modules/auth/guards/` |

### 4.14 Limites connues

- Le verrou anti-rafraîchissement concurrent vit **dans la mémoire du
  processus**. Avec plusieurs instances de l'API, il faudra un verrou partagé
  (Redis ou verrou PostgreSQL).
- Le BFF lit la session en base à chaque requête authentifiée. Un cache serait
  utile si la charge augmente.

---

## 5. Restes à faire

- **Verrou de rafraîchissement partagé** (Redis ou verrou PostgreSQL), dès qu'il y aura plusieurs instances de l'API (§ 4.14).
- **Vérification de l'audience** (`aud`), si un mappeur d'audience est configuré dans Keycloak.
- **Recette de bout en bout** :
  - connexion Keycloak ;
  - mutation avec cookie et CSRF ;
  - expiration de la session ;
  - déconnexion SSO.
- **Frontend** : en cas de 403 « Jeton CSRF invalide », relire `/auth/csrf` et rejouer la requête une fois.
