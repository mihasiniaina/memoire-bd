# Le BFF (Backend For Frontend) dans le projet Frais médicaux CEM

## 1. Le BFF en une phrase

Le **BFF** est le backend NestJS qui se charge **de la connexion à la place du
navigateur**. Il discute avec Keycloak, conserve les jetons OAuth chez lui et
ne remet au navigateur qu'un simple **cookie de session**.

> **Analogie** : à un vestiaire, vous laissez votre manteau (les jetons) et on
> vous donne un ticket numéroté (le cookie). Le ticket seul n'a aucune valeur
> en dehors du vestiaire. C'est le vestiaire (le BFF) qui garde le manteau et
> le rend quand c'est nécessaire.

## 2. Pourquoi un BFF ?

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

## 3. Les acteurs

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

## 4. Les trois éléments que manipule le navigateur

| Élément | Contenu | Protection |
|---|---|---|
| Cookie `cem_session` | Valeur aléatoire. En base, on ne stocke que son empreinte SHA-256. | `httpOnly`, `SameSite=Lax`, `Secure` en production |
| Cookie `cem_connexion` | Transaction de connexion chiffrée (`state`, `nonce`, `code_verifier` PKCE, page de retour) | `httpOnly`, chemin limité à `/auth`, durée 10 min |
| Jeton CSRF | Renvoyé par `GET /auth/me`, à renvoyer dans l'en-tête `X-CSRF-Token` | Gardé en mémoire par le frontend, exigé pour toute mutation |

## 5. Comment se déroule une connexion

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

## 6. Ce qui se passe à chaque requête

Chaque appel à l'API traverse cette chaîne (`AppModule`) :

```
Requête + cookie cem_session
 1. ClsMiddleware          ouvre un contexte propre à la requête (nestjs-cls)
 2. TokenAuthMiddleware    retrouve la session à partir de l'empreinte du cookie
                           ├─ session révoquée ou expirée  → requête traitée comme anonyme
                           ├─ access_token expiré dans moins de 60 s → rafraîchissement (§7)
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

## 7. Le rafraîchissement des jetons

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

## 8. Durées de vie

| Paramètre | Valeur par défaut | Effet |
|---|---|---|
| `SESSION_IDLE_TTL_SECONDS` | 30 min | Sans activité, la session expire |
| `SESSION_ABSOLUTE_TTL_SECONDS` | 15 jours | Durée maximale, même avec activité |
| Expiration du refresh token Keycloak | réglée dans Keycloak | L'inactivité est plafonnée à cette valeur |
| Cookie de transaction | 10 min | Délai pour terminer la connexion |

## 9. La déconnexion

1. Le frontend appelle `POST /auth/deconnexion` (avec le cookie et le jeton CSRF).
2. Le BFF révoque le `refresh_token` auprès de Keycloak, marque la session
   révoquée en base et efface le cookie.
3. Il renvoie l'URL de fin de session Keycloak. Le frontend y redirige le
   navigateur pour fermer aussi la session **SSO**. Sans cette étape, un nouveau
   clic sur « Se connecter » reconnecterait l'utilisateur sans lui demander son
   mot de passe.

## 10. Les routes du BFF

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

## 11. Ce que doit faire le frontend

Le BFF simplifie le frontend à quatre règles :

1. Envoyer le cookie à chaque requête : `credentials: "include"`.
2. Après `GET /auth/me`, mémoriser `csrfToken` et l'envoyer dans `X-CSRF-Token`
   pour chaque POST, PUT, PATCH et DELETE.
3. Pour se connecter, **naviguer** vers `/auth/connexion` (et non faire un `fetch`).
4. Sur un 401, considérer l'utilisateur comme déconnecté.

Dans `memoire-fd`, ces règles sont mises en œuvre par
`src/shared/infrastructure/http/api.ts` et la feature `src/features/auth/`.

## 12. Configuration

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

## 13. Où trouver le code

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

## 14. Limites connues

- Le verrou anti-rafraîchissement concurrent vit **dans la mémoire du
  processus**. Avec plusieurs instances de l'API, il faudra un verrou partagé
  (Redis ou verrou PostgreSQL).
- Le BFF lit la session en base à chaque requête authentifiée. Un cache serait
  utile si la charge augmente.

Pour aller plus loin : les audits `docs/audits/03-bff-keycloak.md`,
`09-verification-jetons.md`, `10-middleware-rafraichissement.md` et
`13-impacts-frontend.md`.
