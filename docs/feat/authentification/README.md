# Fonctionnalité « authentification » : récapitulatif des modifications

Ce dossier résume ce qui a été livré pour l'authentification et les droits :

- connexion déléguée à Keycloak ;
- sessions côté serveur (BFF) ;
- rôles, groupes et permissions (RBAC) ;
- invitation des utilisateurs ;
- thème de connexion ;
- vérification des jetons à chaque requête ;
- branchement du frontend ;
- **deuxième phase (17–19/12/2026)** : comptes Gmail, toutes les routes fermées par défaut, permissions métier appliquées par l'API et par l'interface, nouveau parcours de connexion (page d'accueil, thème Keycloak, message de succès).

Il remplace `docs/BFF.md` : l'explication du BFF est reprise intégralement au § 4. La deuxième phase est détaillée au § 5, les pistes d'amélioration au § 6.

Abréviations : **bd** = `memoire-bd` (backend et thème Keycloak), **fd** = `memoire-fd` (frontend).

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
| **Deuxième phase** | | | |
| `4571a99` | bd | 17/12/2026 | Comptes limités aux adresses Gmail (BFF, Keycloak) |
| `1d87a18` | bd | 17/12/2026 | Thème Keycloak : champ Gmail, première refonte |
| `75264ef` | bd | 17/12/2026 | Thème monté par volume, construit sans Maven installé |
| `1b85dae` | fd | 17/12/2026 | Première refonte de la page d'accueil |
| `d7248ff` | fd | 17/12/2026 | Adresses Gmail exigées dans les formulaires utilisateurs |
| `55445d3` | bd | 17/12/2026 | Seed de sécurité réparé |
| `80f3170` | bd | 17/12/2026 | Toutes les routes fermées par défaut, permissions métier appliquées |
| `d76fcb0` | fd | 17/12/2026 | Suppression du mode « données simulées » |
| `5f21bc8` | fd | 18/12/2026 | Types API régénérés avec l'énumération `PermissionCode` |
| `cf3c166` | fd | 18/12/2026 | Navigation et boutons selon les permissions |
| `41376ca` | fd | 18/12/2026 | Vérification de session à l'ouverture, redirection vers Keycloak |
| `92201ad` | fd | 18/12/2026 | Page d'accueil plein écran, photo d'une guichetière |
| `ef66f99` | bd | 18/12/2026 | Callback vers le front, réglages du realm (durées, force brute) |
| `94f0044` | bd | 18/12/2026 | Thème Keycloak sobre, sur un écran, messages dans le formulaire |
| `610ca7c` | bd | 18/12/2026 | Champ e-mail vide signalé seulement à l'envoi |
| `88984ff` | bd | 18/12/2026 | Essai : message de succès dans Keycloak (remplacé par `506e403`) |
| `f2c6708` | fd | 18/12/2026 | Bannière de succès retirée de la page d'accueil |
| `506e403` | bd | 19/12/2026 | Envoi classique rétabli, marqueur `connexion=reussie` après la session |
| `53ec9f4` | fd | 19/12/2026 | Notification « Connexion réussie » sur la page demandée |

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
    B-->>U: Cookie cem_session + 302 vers FRONTEND/agents?connexion=reussie
    F->>B: GET /auth/me (cookie)
    B-->>F: Utilisateur, rôles, permissions, csrfToken
    Note over F: Notification « Connexion réussie »,<br/>puis le marqueur est retiré de l'adresse
```

Points clés :

- **PKCE** (`code_challenge` / `code_verifier`) : un code d'autorisation
  intercepté est inutilisable sans le `code_verifier`, qui n'a jamais quitté le BFF.
- **state** et **nonce** protègent contre la falsification de requête au callback
  et contre le rejeu de l'`id_token`.
- **retour** n'accepte qu'un chemin relatif (`/…`, jamais `//…`), pour éviter de
  rediriger l'utilisateur vers un site externe.
- En cas d'échec, le BFF redirige vers `FRONTEND/connexion?erreur=authentification`
  et la page d'accueil affiche un message.
- Le marqueur `connexion=reussie` n'est ajouté **qu'après la création de la
  session** (dernière étape du callback, § 5.6). Il n'ouvre aucun droit : le
  frontend vérifie toujours la session par `/auth/me`.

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

Depuis `80f3170`, **toutes les autres routes de l'API exigent une session** :
seules `/auth/connexion`, `/auth/connexion-url`, `/auth/callback` et
`/auth/registration/complete` portent `@RoutePublique()` (§ 5.2).

### 4.11 Ce que doit faire le frontend

Le BFF simplifie le frontend à quatre règles :

1. Envoyer le cookie à chaque requête : `credentials: "include"`.
2. Après `GET /auth/me`, mémoriser `csrfToken` et l'envoyer dans `X-CSRF-Token`
   pour chaque POST, PUT, PATCH et DELETE.
3. Pour se connecter, **naviguer** vers `/auth/connexion` (et non faire un `fetch`).
4. Sur un 401, considérer l'utilisateur comme déconnecté.

Dans `memoire-fd`, ces règles sont mises en œuvre par
`src/shared/infrastructure/http/api.ts` et la feature `src/features/auth/`.
Depuis la deuxième phase, le routeur vérifie aussi la session et les
permissions **avant** d'afficher une page (§ 5.4).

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
| Route publique (`@RoutePublique`) | `src/modules/auth/decorators/route-publique.decorator.ts` |
| Adresse de retour après connexion | `src/modules/auth/redirection-frontend.ts` |
| Codes et catalogue des permissions | `src/modules/securite/permissions/permission-codes.ts`, `permission-catalog.ts` |
| Règle Gmail | `src/common/utils/gmail.ts` |
| Thème Keycloak | `keycloak-theme/src/login/` |

### 4.14 Limites connues

- Le verrou anti-rafraîchissement concurrent vit **dans la mémoire du
  processus**. Avec plusieurs instances de l'API, il faudra un verrou partagé
  (Redis ou verrou PostgreSQL).
- Le BFF lit la session en base à chaque requête authentifiée. Un cache serait
  utile si la charge augmente.

---

## 5. Deuxième phase : parcours de connexion et permissions (17–19/12/2026)

Cette phase répond à trois demandes : n'accepter que des comptes Gmail,
appliquer réellement les permissions, et revoir le parcours de connexion
(page d'accueil, page Keycloak, retour dans l'application). Elle corrige au
passage les constats B-02 et B-03 de l'audit backend et F-02 de l'audit
frontend (§ 5.9).

Chaque point suit le même plan : **besoin**, **réalisation**, **vérification**.

### 5.1 Comptes limités aux adresses Gmail

**Besoin** : remplacer « courriel » par une adresse Gmail, vérifiée côté client et côté serveur.

**Réalisation** (`4571a99`, `1d87a18`, `d7248ff`)
- **Une règle unique**, dupliquée à l'identique en trois endroits :
  - `src/common/utils/gmail.ts` (BFF) ;
  - `keycloak-theme/src/login/gmail.ts` (thème) ;
  - le formulaire utilisateur du frontend.
  Motif : 6 à 30 caractères (lettres, chiffres, points), pas de point au début ni de double point, suffixe `+…` accepté, domaine `@gmail.com`.
- **BFF** : la création d'un compte et la liaison au callback refusent une autre adresse.
- **Keycloak** : `keycloak-setup.sh` ajoute un validateur `pattern` à l'attribut `email` du profil utilisateur. Keycloak refuse donc aussi une autre adresse, même depuis sa console d'administration.
- **Thème et frontend** : vérification avant l'envoi, après retrait des espaces autour de l'adresse.

**Vérification** : test `utilisateur.service.spec.ts` (adresse normalisée en minuscules et sans espaces).

### 5.2 Toutes les routes fermées par défaut

**Besoin** : les lectures métier étaient accessibles sans connexion (audit B-02).

**Réalisation** (`80f3170`)
- `SessionAuthGuard` devient un **guard global** (`APP_GUARD`). L'ordre est : session (401), puis CSRF sur les mutations (403), puis permissions (403).
- Le décorateur `@RoutePublique()` ouvre explicitement les 4 routes OIDC (§ 4.10). Toute nouvelle route est donc fermée tant qu'on ne l'ouvre pas.
- Les `@UseGuards(SessionAuthGuard, PermissionsGuard)` répétés dans les contrôleurs ont été retirés : c'est désormais le comportement global.

**Vérification** : `src/modules/securite/authorization/routes-protegees.spec.ts` parcourt les contrôleurs et échoue si une route métier n'a pas de permission, ou si une route publique apparaît en dehors des 4 routes OIDC. Testé aussi à la main : `GET /agents` sans cookie renvoie 401.

### 5.3 Permissions métier

**Besoin** : appliquer une permission par entité et par action. Les permissions portent sur les **entités métier** uniquement (pas de module `personnes`). Les conjoints et enfants relèvent d'un module à part.

**Réalisation** (`80f3170`)
- **Codes typés** : `permission-codes.ts` déclare l'arbre `PERMISSIONS` et le type `PermissionCode`. Une faute de frappe dans un code devient une erreur de compilation.
- **Catalogue** (`permission-catalog.ts`) :

  | Module | Actions |
  |---|---|
  | `agents`, `beneficiaires`, `prestataires` | `lire`, `creer`, `modifier`, `supprimer` |
  | `familles_agents` (conjoints, enfants) | `lire`, `creer`, `modifier`, `supprimer` |
  | `attestations` (prises en charge) | CRUD + `approuver`, `rejeter` |
  | `structures`, `lieux`, `categories` (référentiels) | CRUD |
  | `suppression` (demandes de suppression) | `creer`, `lire`, `approuver`, `rejeter` |
  | `utilisateurs`, `roles`, `groupes`, `permissions`, `invitations`, `journal`, `notifications` | inchangés |

- **Contrôleurs** :
  - entités : `lire` sur toute la classe, `creer` sur POST, `modifier` sur PATCH ;
  - référentiels : les listes (GET) restent ouvertes à tout utilisateur connecté, car les formulaires en ont besoin ; seules les écritures exigent une permission ;
  - demandes de suppression : la création exige `suppression.creer` **et** `<module>.supprimer` sur la ressource visée (`permission-par-racine.ts`). La liste exige `suppression.lire`, sans exception pour ses propres demandes.
- **Seed** (`npm run seed:securite`) :
  - il synchronise le catalogue : il crée les nouveaux codes et supprime ceux qui ont disparu ;
  - `heriteDe` accorde un nouveau code aux rôles qui avaient l'ancien (par exemple `familles_agents.*` à ceux qui avaient `agents.*`), à la création du code seulement ;
  - il ne crée que le rôle **ADMIN**, avec toutes les permissions ; `SECURITE_ADMIN_EMAIL` et `SECURITE_ADMIN_PASSWORD` créent le premier compte ;
  - ce compte devient le super admin principal : voir [Super administrateur](../super-admin/README.md).
- **Contrat** : `/auth/me` publie `permissions` avec l'énumération OpenAPI `PermissionCode`. `npm run api:types` en fait un type TypeScript pour le frontend (`5f21bc8`).

**Vérification** : `permission-catalog.spec.ts`, `routes-protegees.spec.ts` ; base contrôlée après le seed (64 permissions, toutes attribuées à ADMIN).

### 5.4 Permissions dans l'interface

**Besoin** : bloquer la navigation vers une page interdite, griser ce qui n'est pas permis.

**Réalisation** (`d76fcb0`, `cf3c166`)
- **Mode « données simulées » supprimé** (`d76fcb0`) : un seul chemin de données, l'API, ce qui évite de tester des droits sur de fausses données.
- **Domaine** `src/shared/domain/authorization/` : `PERMISSIONS`, règles `AccessRule` (`allOf`, `anyOf`), `isAllowed`, `missingPermissions`, `deletionRule(m)` = `m.supprimer` + `suppression.creer`.
- **Registre des pages** `src/app/pages.config.tsx` : chaque page déclare son chemin, son titre, sa règle d'accès et son entrée de menu. Le routeur, le menu et le titre de l'en-tête en dérivent.
- **Routeur en mode données** (React Router 7, `createBrowserRouter`) : les *loaders* jouent le rôle de middleware de navigation (`src/app/router/guards.ts`) :
  - sans session, redirection vers `/connexion?retour=<page demandée>` ;
  - sans la permission, page 403 dans la coquille de l'application ;
  - `/` redirige vers la première page autorisée du menu ;
  - le code d'une page (`React.lazy`) n'est téléchargé que si l'accès est accordé.
- **Session partagée** : la session est une requête TanStack Query (`['auth','session']`), lue à la fois par les loaders et par `AuthProvider`.
- **Menu** : une entrée interdite reste visible, grisée, avec un cadenas.
- **Boutons** : la propriété `requires` de `Button` grise le bouton, avec une infobulle qui nomme la permission manquante. Elle est appliquée sur toutes les pages métier, y compris les onglets des référentiels.
- **Réponses 403 de l'API** : le message brut « Permissions insuffisantes : … » devient « Action non autorisée… ».

**Vérification** : `access.test.ts` et `guards.test.ts` ; parcours connecté rejoué (§ 5.8).

### 5.5 Page d'accueil et vérification de session

**Besoin** : une page d'accueil moins rouge, sur un seul écran, qui vérifie la session à l'ouverture et envoie vers Keycloak si nécessaire.

**Réalisation** (`1b85dae`, `41376ca`, `92201ad`)
- **Mise en page** :
  - fond blanc et gris, le rouge réservé à l'accent et au bouton ;
  - photo d'une guichetière (EqualStock, licence Unsplash gratuite) sous un dégradé sombre neutre ;
  - exactement un écran (`h-dvh overflow-hidden`, tailles en `clamp()`), les blocs secondaires masqués sur les écrans bas : la page ne défile jamais.
- **Vérification de session** :
  - pendant l'appel `/auth/me`, le bouton est désactivé et affiche « Vérification de votre session… » ;
  - session valide : redirection vers la page demandée (`?retour=`) ;
  - pas de session : redirection automatique vers Keycloak, **une seule fois par onglet** (indicateur en `sessionStorage`) ;
  - après un échec (`?erreur`) ou une déconnexion volontaire (« Vous êtes déconnecté »), pas de redirection automatique.

**Vérification** : `autoLogin.test.ts` ; captures à 1440×900 et 1280×600 ; parcours rejoué.

### 5.6 Thème Keycloak

**Besoin** : une page Keycloak sobre (logo seul, sans fond rouge ni textes défilants), sur un écran, avec des messages lisibles.

**Réalisation** (`94f0044`, `610ca7c`, `506e403`)
- **Mise en page** : fond gris neutre, panneau blanc avec le logo seul (sans textes CEM, surtitre ni pied de page), contenu sur un écran.
- **Messages** :
  - ils s'affichent entre « Mot de passe oublié ? » et le bouton ;
  - compte inconnu ou mauvais mot de passe : « Identifiants invalides. » (surcharge de `invalidUserMessage`), avec les deux champs en rouge ;
  - un champ e-mail vide n'est signalé qu'à l'envoi : un message affiché quand le champ perdait le focus décalait le lien « Mot de passe oublié ? » sous le clic.
- **Session de connexion expirée** (`loginTimeout`) : avertissement orange, e-mail conservé (`sessionStorage`), curseur placé sur le mot de passe.
- **Mot de passe oublié** :
  - un seul champ « Adresse e-mail », vérifié comme Gmail ;
  - puis l'écran « Vérifiez votre boîte mail », sans retour automatique, avec « Renvoyer l'e-mail » (60 s d'attente) et « Retour à la connexion ».
- **Pages « Page expirée » et « Erreur »** au style du thème.
- **Réglages du realm** (`keycloak-setup.sh`, `ef66f99`) :
  - `accessCodeLifespanLogin` = 60 min pour finir une connexion ;
  - `actionTokenGeneratedByUserLifespan` = 15 min pour le lien de réinitialisation ;
  - protection contre la force brute : blocage après 5 échecs, attente croissante jusqu'à 15 min.
- **Déploiement** : `npm run build-keycloak-theme` construit le JAR (Maven dans une image Docker, rien à installer), puis redémarre Keycloak, qui lit le thème par un volume.

### 5.7 Annonce de la connexion réussie

**Besoin** : après des identifiants corrects, arriver directement sur la page demandée, sans repasser par la page d'accueil, avec un message de succès.

**Démarche**
1. **Première version** (`ef66f99`) : le callback renvoyait vers la page d'accueil, qui affichait une bannière puis redirigeait. Défaut : un détour visible par la page d'accueil.
2. **Deuxième version** (`88984ff`) : le thème envoyait le formulaire en arrière-plan (`fetch`, `redirect: "manual"`) et affichait le succès dans Keycloak quand la réponse était une redirection. Abandonnée, pour trois raisons :
   - Keycloak redirige aussi pour une action requise ou une page expirée : le succès était **deviné**, et pouvait être faux ;
   - il fallait contourner deux mécanismes internes (rechargement de Keycloakify quand son gabarit est monté deux fois, contrôle `checkAuthSession` de Keycloak) ;
   - le thème devait évaluer le script de la réponse, ce qui empêche une CSP stricte.
3. **Version retenue** (`506e403`, `53ec9f4`) : le modèle des « messages flash ».
   - Keycloak reçoit un envoi de formulaire classique.
   - Le BFF ajoute `?connexion=reussie` à la page demandée **après** la création de la session (`redirection-frontend.ts`).
   - Le frontend affiche la notification « Connexion réussie. Bienvenue, <nom> ! », puis retire le marqueur de l'adresse : un rafraîchissement ne la réaffiche pas.
   - La redirection `/` → première page autorisée conserve le marqueur.
   - La zone de notifications est désormais montée **une seule fois**, dans la coquille de l'application (et non plus dans chacune des 10 pages) : un message n'est plus perdu pendant un changement de page.

**Vérification** : `redirection-frontend.spec.ts` (4 tests), `loginSuccess.test.ts`, `guards.test.ts`.

### 5.8 Recette de bout en bout

Un script Puppeteer a rejoué le parcours sur le vrai Keycloak, le BFF et le frontend :

| Étape | Résultat attendu | Statut |
|---|---|---|
| Ouvrir `/agents` sans session | Redirection automatique vers Keycloak | OK |
| E-mail entouré d'espaces + mauvais mot de passe | « Identifiants invalides. », deux champs en rouge | OK |
| Bons identifiants | Arrivée directe sur `/agents`, notification verte | OK |
| Adresse après l'arrivée | `?connexion=reussie` retiré | OK |
| Rafraîchissement | Pas de nouvelle notification | OK |
| Déconnexion | Page d'accueil, « Vous êtes déconnecté », pas de redirection | OK |
| Mot de passe oublié | Un seul champ, pré-rempli ; écran « Vérifiez votre boîte mail » | OK |
| Erreurs JavaScript | Aucune | OK |

Non couvert : l'avertissement de session expirée (il faut attendre 60 min) et la réception réelle de l'e-mail de réinitialisation (pas de serveur SMTP de test en marche, § 6.1). Le script n'est pas encore versionné (§ 6.4).

### 5.9 Effet sur les audits

| Constat | Avant | Après |
|---|---|---|
| B-02 Lectures sans connexion | P0 ouvert | **Corrigé** (`80f3170`, § 5.2) |
| B-03 Mutations sans permission | P0 ouvert | **Corrigé** pour les routes ; le contrôle au niveau de l'objet reste à faire (§ 6.2) |
| B-06 Pas de limitation de débit | P1 ouvert | **Partiel** : la connexion Keycloak est protégée contre la force brute ; l'API ne l'est pas encore |
| F-02 Permissions seulement affichées | P0 ouvert | **Corrigé** : l'API applique les permissions, le frontend gère 401 et 403 |
| F-04 Pas d'*error boundary* | P1 ouvert | **Corrigé en grande partie** : `errorElement` sur les routes, pages 403 et 404 |
| F-11 Mocks non typés | P2 ouvert | **Sans objet** : le mode simulé est supprimé |

Le détail figure dans `docs/audit/AUDIT_GLOBAL_BACKEND.md` et `memoire-fd/docs/audit/AUDIT_GLOBAL_FRONTEND.md` (section « Suivi des corrections »).

---

## 6. Pistes d'amélioration

Classées par thème ; la priorité suit l'échelle des audits (P0 à P3).

### 6.1 Fiabilité du parcours de connexion

- **P1 – Serveur SMTP de test** : `keycloak-setup.sh` vise `mailpit:1025`, mais aucun conteneur Mailpit ne tourne dans le devcontainer. Ajouter Mailpit à `docker-compose` pour recevoir et tester les e-mails d'invitation et de réinitialisation.
- **P2 – Message de compte bloqué** : après 5 échecs, Keycloak affiche « Ce compte est temporairement désactivé ». Ce message révèle que le compte existe (énumération). L'aligner sur « Identifiants invalides. » ou un message neutre « Trop de tentatives, réessayez plus tard ».
- **P2 – Déblocage par l'administrateur** : un compte bloqué par la force brute ne peut être débloqué que par la console Keycloak. Ajouter une action « Débloquer » dans la page Utilisateurs et droits (`DELETE attack-detection/brute-force/users/{id}`).
- **P2 – Session de connexion expirée** : tester l'avertissement orange sur le vrai Keycloak, en réduisant temporairement `accessCodeLifespanLogin`.
- **P3 – Jeton CSRF périmé** : sur un 403 « Jeton CSRF invalide », relire `/auth/csrf` et rejouer la requête une fois.

### 6.2 Autorisations

- **P1 – Contrôle au niveau de l'objet** : vérifier par exemple qu'une attestation n'est pas approuvée par son propre demandeur, ou qu'une demande de suppression n'est pas décidée par son auteur.
- **P2 – Permissions changées en cours de session** : le frontend lit les permissions une fois (`/auth/me`, cache infini). Un changement de rôle n'est visible qu'après reconnexion. Pistes :
  - relire `/auth/me` au retour sur l'onglet ;
  - mieux : utiliser la notification temps réel du module `securite` pour invalider la session en cache.
- **P2 – Double authentification** : rendre le TOTP obligatoire pour les comptes administrateurs (action requise `CONFIGURE_TOTP` dans Keycloak). Le parcours retenu (§ 5.7) est compatible sans modification.
- **P3 – Vérification de l'audience** (`aud`), si un mappeur d'audience est configuré dans Keycloak.

### 6.3 Maintenabilité

- **P2 – Règle Gmail en trois exemplaires** (BFF, thème, frontend). La publier depuis le BFF (endpoint de configuration ou paquet partagé), ou s'appuyer sur le validateur du profil Keycloak comme source unique.
- **P2 – Marqueur `connexion=reussie` en deux exemplaires** (`redirection-frontend.ts` et `routes.ts`). Il est documenté des deux côtés, mais pourrait être exposé par le contrat OpenAPI.
- **P3 – Thème Keycloak** :
  - `npx tsc` à la racine du backend inclut `keycloak-theme/` et échoue : exclure ce dossier du `tsconfig.json` racine ;
  - l'erreur ESLint `ofTypeI18n` (code généré par Keycloakify) est à corriger.
- **P3 – Rechargement à chaud de l'API** : `nest start --watch` ne voit pas les fichiers modifiés depuis Windows dans le devcontainer. Activer la surveillance par sondage (`CHOKIDAR_USEPOLLING` ou `watchOptions` de TypeScript).

### 6.4 Tests et livraison

- **P1 – Versionner la recette de bout en bout** (§ 5.8) : en faire une suite Playwright dans le dépôt, avec un compte de test dédié, lancée en CI. Le test des mauvais identifiants devra débloquer le compte après coup (protection contre la force brute).
- **P2 – Tests des composants** du parcours : `LoginPage`, `useLoginSuccessToast`, `Button` avec `requires` (Testing Library).
- **P2 – Purge des sessions expirées** (audit B-13) et **limitation de débit** sur `/auth/*` (audit B-06).

### 6.5 Expérience et accessibilité

- **P2 – Accessibilité** des pages de connexion : contrastes (texte gris sur fond gris), ordre de tabulation, annonce des messages aux lecteurs d'écran (`aria-live` en place, à valider avec un outil).
- **P3 – Petits écrans** : vérifier le thème Keycloak et la page d'accueil sous 400 px de large (les captures automatiques sont limitées à 504 px).
- **P3 – Crédit photo** : mentionner EqualStock (Unsplash) dans les mentions légales, même si la licence ne l'exige pas.

## 7. Mises à jour de la campagne de corrections (22–23/12/2026)

- **Invitations (U2, U3)** : Keycloak envoie les e-mails par le SMTP Gmail (`smtp.gmail.com:587`, STARTTLS). La configuration du realm se fait avec `scripts/keycloak-smtp.sh` et les variables `SMTP_*` de `.env.example`. L'envoi reste synchrone, et un échec renvoie un message lisible (`messageEchecEnvoi`).
- **Annulation d'invitation (U5)** : annuler une invitation non terminée supprime aussi le compte Keycloak créé.
- **Délai d'inactivité (S6)** : `/auth/me` renvoie `inactiviteSecondes`. Le front s'en sert pour afficher la fenêtre « Session expirée » au bon moment.
- **Swagger (S5)** : `/docs` n'est servi que si `SWAGGER_ACTIF` vaut vrai, ce qui est le cas par défaut en développement seulement.
- **CORS** : l'en-tête `Content-Disposition` est exposé, pour que le front lise le nom des PDF.
- **Validation du nom (U7)** : la règle `@Matches` en double sur le nom de l'utilisateur est retirée, ce qui supprime le message répété.

Restent à faire (voir `docs/corrections-restantes.md`) :
- P6 : adresses limitées à Gmail ;
- P7 : `keycloakId` et erreur brute dans `GET /invitations` ;
- P9 : codes ou identifiants de rôle ;
- U6 : désactivation en double ;
- P3 : variable `PERMISSIONS_ROLES_ACTIVES` inutilisée.
