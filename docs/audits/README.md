# Audits de l'authentification

Ce dossier regroupe les fiches d'audit associées aux commits de la branche `feat/authentification`.

Chaque fiche décrit :

- l'objectif du commit ;
- les tâches réalisées ;
- la méthode et les choix techniques ;
- les fichiers concernés ;
- les vérifications exécutées ;
- les améliorations possibles ;
- une conclusion.

## Index

| # | Commit | Fiche | Contenu |
|---|---|---|---|
| 1 | `fix(prisma): restaurer la migration de cause de suppression` | [01 — Migration cause de suppression](01-migration-cause-suppression.md) | Restauration de la migration `cause_suppression` et alignement des modèles. |
| 2 | `feat(securite): ajouter le schéma RBAC et la refonte utilisateur` | [02 — Schéma RBAC](02-schema-rbac.md) | Schéma `securite`, modèles RBAC, refonte de `Utilisateur`, migration. |
| 3 | `feat(auth): ajouter le BFF Keycloak et les sessions` | [03 — BFF Keycloak](03-bff-keycloak.md) | OIDC, sessions, cookies, CSRF, guards et catalogue de permissions. |
| 4 | `feat(securite): exposer les rôles, groupes et invitations` | [04 — RBAC et invitations](04-rbac-invitations.md) | API rôles/groupes/permissions/invitations, seed et script Keycloak. |
| 5 | `feat(utilisateurs): orchestrer les comptes et l'invitation` | [05 — Utilisateurs](05-utilisateurs.md) | Orchestration Keycloak/PostgreSQL, invitation, rôles, désactivation. |
| 6 | `feat(theme): ajouter le thème Keycloakify CEM` | [06 — Thème Keycloakify](06-theme-keycloakify.md) | Template, CSS, page `Info`, logo, JAR et vérifications visuelles. |
| 7 | `docs(auth): consolider l'audit de l'authentification` | [07 — Audit global](07-audit-global.md) | Synthèse, couverture des exigences, risques et prochaines étapes. |
| 8 | `refactor: remove unused business modules` | [08 — Suppression des modules](08-suppression-modules.md) | Retrait des modules acte, plafond, facturation et règles PEC. |
| 9 | `1fbd735` `feat(auth): verify access tokens against Keycloak JWKS` | [09 — Vérification des jetons](09-verification-jetons.md) | Signature JWKS, émetteur, client, sujet, expiration ; 401 et 502 distingués. |
| 10 | `fd17d7d` `feat(auth): add token auth middleware with safe refresh handling` | [10 — Middleware et rafraîchissement](10-middleware-rafraichissement.md) | `TokenAuthMiddleware`, refresh partagé entre requêtes, rotation des jetons, révocation ciblée. |
| 11 | `0d24b29` `test(auth): make JWKS source overridable to stabilize verifier tests` | [11 — Stabilisation des tests](11-stabilisation-tests-jwks.md) | Suppression du mock de module instable. |
| 12 | `0435b24` `feat(audit): track mutation actors via nestjs-cls` + `3b51713` (tests) | [12 — Acteurs des mutations](12-acteurs-mutations-cls.md) | nestjs-cls, extension Prisma d'audit, `MutationAuthGuard`. |
| 13 | — (fiche de liaison) | [13 — Impacts frontend](13-impacts-frontend.md) | Exigences imposées au frontend, couverture par `memoire-fd@872d522`, ordre de fusion. |

## Documents liés

- [`../../AUDIT_AUTHENTIFICATION.md`](../../AUDIT_AUTHENTIFICATION.md) — audit détaillé de l'implémentation.

## Convention

- Les fiches sont numérotées dans l'ordre des commits.
- Une fiche ne décrit que le périmètre de son commit.
- Les secrets, mots de passe et données locales ne sont jamais reproduits.
