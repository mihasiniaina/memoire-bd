# Audit 10 — Middleware d'authentification et rafraîchissement sûr des jetons

> Commit `fd17d7d` — `feat(auth): add token auth middleware with safe refresh handling`
> Branche : `develop` (propagé sur `feat/audite` et `feat/soft-delete`) · 2026-12-14 · 6 fichiers, +284 / −29

## 1. Objectif

- Vérifier les jetons et extraire leur contenu pour chaque requête, dans un
  **middleware**, avant les guards et contrôleurs.
- Fiabiliser le cycle de vie OAuth 2.0 : rafraîchissement proactif, rotation des
  refresh tokens, révocation seulement quand elle est justifiée.

Décision validée : conserver le modèle **BFF** (option A). Le navigateur ne
détient qu'un cookie de session httpOnly et ne voit jamais les jetons OAuth.

## 2. Tâches réalisées

### 2.1 `TokenAuthMiddleware` (nouveau)

1. Lit le cookie de session. S'il est absent, la requête continue sans être
   authentifiée.
2. Appelle `SessionService.obtenirContexte()` : charge la session, rafraîchit si
   nécessaire, vérifie le jeton d'accès (audit 09).
3. Expose le contexte dans `req.auth`. Si la session est invalide, le cookie est
   effacé et la requête continue sans être authentifiée.
4. Une erreur d'infrastructure (Keycloak indisponible) est transmise à `next(err)`
   et renvoyée en 502.

Le middleware **n'interdit rien** : le refus reste porté par les guards, ce qui
garde accessibles les routes publiques (`/auth/connexion`, `/auth/callback`).

### 2.2 `SessionService`

| Comportement | Avant | Après |
|---|---|---|
| Vérification du jeton | aucune | `verifierJetonSession()` à chaque requête et à la création de session |
| Jeton expiré malgré l'horodatage local | accepté | un seul rafraîchissement, puis nouvelle vérification |
| Rafraîchissements concurrents | N appels Keycloak, rotation cassée → session révoquée | un seul appel partagé par session (`rafraichissementsEnCours`) et relecture de la session en base |
| Nouveau jeton après refresh | stocké tel quel | vérifié **avant** d'être enregistré |
| Échec du refresh | session toujours révoquée | révoquée seulement sur `401` (`invalid_grant`, jeton rejeté) ; une panne (502) est remontée sans révocation |

### 2.3 Autres changements

- `AuthContext` contient désormais `jeton: JetonAccesVerifie` (données extraites du jeton).
- `SessionAuthGuard` se contente d'exiger `req.auth`, puisque la vérification
  est faite en amont.
- `AuthModule` déclare `TokenVerifierService` et `TokenAuthMiddleware`.

## 3. Fichiers

| Fichier | Lignes |
|---|---|
| `src/modules/auth/middlewares/token-auth.middleware.ts` | +42 / −0 |
| `src/modules/auth/session/session.service.ts` | +117 / −8 |
| `src/modules/auth/session/session.service.spec.ts` | +96 / −0 |
| `src/modules/auth/auth.module.ts` | +19 / −2 |
| `src/modules/auth/guards/session-auth.guard.ts` | +7 / −19 |
| `src/modules/auth/auth.types.ts` | +3 / −0 |

## 4. Vérifications

- `tsc` : OK.
- 4 tests `SessionService` : trois requêtes concurrentes déclenchent un seul
  refresh ; `invalid_grant` révoque la session ; une panne Keycloak ne la
  révoque pas ; un nouveau jeton invalide n'est pas enregistré.
- La suite complète est stable après l'[audit 11](11-stabilisation-tests-jwks.md).

## 5. Risques et limites

- **Verrou en mémoire** : il ne protège qu'un seul processus. Avec plusieurs
  instances de l'API, il faudra un verrou distribué (Redis, ou un verrou
  consultatif PostgreSQL).
- Le middleware ajoute une lecture de session et une vérification de jeton par
  requête authentifiée. La vérification est locale : le JWKS est en cache et il
  n'y a pas d'appel réseau en régime normal.

## 6. Conclusion

Chaque requête authentifiée porte désormais un contexte vérifié. Le
rafraîchissement respecte la rotation des refresh tokens de Keycloak.
