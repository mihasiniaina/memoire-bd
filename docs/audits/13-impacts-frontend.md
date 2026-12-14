# Audit 13 — Modifications requises côté frontend

> Fiche de liaison entre les audits backend [09](09-verification-jetons.md) à
> [12](12-acteurs-mutations-cls.md) et le dépôt `memoire-fd`.
> Réalisation frontend : commit `872d522` — `feat(auth): connect frontend to the BFF authentication`
> (branche `feat/authentification` de `memoire-fd`, audit détaillé dans
> `memoire-fd/docs/commits/fd/872d522/README.md`).

## 1. Contrat imposé par le backend

| # | Exigence backend | Origine | Conséquence sans adaptation |
|---|---|---|---|
| E1 | Les requêtes doivent envoyer le cookie de session (`credentials: "include"`) | BFF, audit 10 | Toutes les requêtes sont anonymes |
| E2 | Toute mutation exige une session valide | `MutationAuthGuard`, audit 12 | 401 sur les 59 routes de mutation métier |
| E3 | Toute mutation exige l'en-tête `X-CSRF-Token` (jeton fourni par `/auth/me`) | `CsrfGuard`, audit 12 | 403 |
| E4 | La connexion passe par `GET /auth/connexion?retour=<chemin relatif>` (redirection complète du navigateur) | BFF OIDC + PKCE | Pas de connexion possible |
| E5 | Un échec du callback redirige vers `FRONTEND_BASE_URL/?erreur=authentification` | `AuthController.callback` | Erreur invisible pour l'utilisateur |
| E6 | Un 401 signifie que la session est expirée, révoquée ou que le refresh a été refusé | audit 10 | L'interface reste dans un état incohérent |
| E7 | La déconnexion passe par `POST /auth/deconnexion`, puis l'URL `url` renvoyée ferme la session SSO Keycloak | BFF | Reconnexion silencieuse via le SSO |
| E8 | `/auth/me` renvoie l'utilisateur réel (`id`, `nom`, `email`, `roles`, `groupes`, `permissions`) | BFF | Profil et permissions fictifs |
| E9 | `FRONTEND_BASE_URL` du backend = origine du frontend (CORS avec cookies) | `main.ts` | Requêtes bloquées par le navigateur |

## 2. Couverture par le commit frontend `872d522`

| # | Réalisation frontend | Fichier principal | Statut |
|---|---|---|---|
| E1 | `createApiClient()` avec `credentials: "include"` pour tous les clients | `src/shared/infrastructure/http/api.ts` | Fait |
| E2 | `RequireAuth` protège toutes les pages ; aucune mutation possible sans session | `features/auth/presentation/components/RequireAuth.tsx` | Fait |
| E3 | Middleware HTTP : `X-CSRF-Token` ajouté hors GET/HEAD/OPTIONS ; jeton mémorisé à chaque `/auth/me` ou `/auth/rafraichir` | `api.ts`, `features/auth/infrastructure/api/auth.ts` | Fait |
| E4 | `LoginPage` → `buildLoginUrl(retour)` (chemin relatif contrôlé) | `features/auth/presentation/pages/LoginPage.tsx` | Fait |
| E5 | `RequireAuth` transmet `?erreur=` à `/connexion`, qui affiche le message | `RequireAuth.tsx`, `LoginPage.tsx` | Fait |
| E6 | `setUnauthorizedHandler` vide la session : retour à la page de connexion | `features/auth/presentation/context/AuthProvider.tsx` | Fait |
| E7 | `logout()` appelle le BFF, puis ouvre l'URL Keycloak | `AuthProvider.tsx`, `app/layout/Sidebar.tsx` | Fait |
| E8 | Domaine `User`, `Role`, `Group` aligné sur `AuthMeDto` ; profil réel dans la Sidebar ; `hasPermission` / `RequirePermission` | `shared/domain/session/*` | Fait |
| E9 | Configuration de déploiement | `.env` backend | **À faire au déploiement** |

## 3. Actions restantes

| Priorité | Action | Dépôt |
|---|---|---|
| P1 | Régénérer les types OpenAPI (`npm run api:types`) avec un backend qui expose `/auth`, puis supprimer `authPaths.ts`, écrit à la main | fd |
| P1 | Recette de bout en bout : connexion Keycloak, mutation (cookie + CSRF), expiration, déconnexion SSO | fd + bd |
| P1 | Vérifier en base que `created_by` / `updated_by` contiennent l'identifiant de l'utilisateur connecté après une mutation faite depuis l'interface | bd |
| P2 | Masquer les actions de mutation selon les permissions (`RequirePermission`) quand le catalogue de permissions métier sera défini | fd |
| P2 | Gérer un 403 « Jeton CSRF invalide » en relisant `/auth/csrf` puis en rejouant la requête une fois | fd |

## 4. Ordre de fusion recommandé

1. `memoire-bd` : `develop` (audits 09 à 11) est déjà compatible avec le frontend
   actuel, car les mutations métier n'y sont pas encore protégées.
2. `memoire-fd` : fusionner `feat/authentification`.
3. `memoire-bd` : fusionner `feat/audite` (audit 12), qui rend obligatoires la
   session et le CSRF sur les mutations.

Si l'ordre est inversé (backend `feat/audite` avant le frontend), toutes les
mutations depuis l'interface actuelle échouent en 401/403.
