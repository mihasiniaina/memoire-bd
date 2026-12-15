# Audit 09 — Vérification cryptographique des jetons d'accès

> Commit `1fbd735` — `feat(auth): verify access tokens against Keycloak JWKS`
> Branche : `develop` (propagé par rebase sur `feat/audite` et `feat/soft-delete`) · 2026-12-14 · 2 fichiers, +231 / −0

## 1. Objectif

Avant ce commit, le BFF considérait un jeton d'accès comme valide sur la seule
base de la date d'expiration enregistrée en base (`session.accessExpireLe`).
Aucune vérification de signature n'était faite : un jeton altéré en base ou émis
pour un autre client n'aurait pas été détecté.

Le commit ajoute une vérification cryptographique complète de chaque jeton
d'accès Keycloak.

## 2. Tâches réalisées

- Création de `TokenVerifierService` (`src/modules/auth/keycloak/token-verifier.service.ts`).
- Création de l'exception `JetonInvalideException` (sous-classe de `UnauthorizedException`).
- Tests unitaires du vérificateur.

## 3. Méthode et choix techniques

| Contrôle | Mise en œuvre |
|---|---|
| Signature | `jwtVerify` (`jose`) contre le JWKS distant `${KEYCLOAK_ISSUER}/protocol/openid-connect/certs` |
| Rotation des clés | `createRemoteJWKSet` : cache 10 min, nouvelle tentative après 30 s si un `kid` est inconnu |
| Algorithmes | liste blanche `RS256`, `PS256`, `ES256` (refus de `none` et du HMAC) |
| Émetteur | `iss` doit valoir `KEYCLOAK_ISSUER` |
| Client | `azp` doit valoir `KEYCLOAK_BFF_CLIENT_ID` |
| Sujet | `sub` doit correspondre au `keycloakSub` de la session (paramètre `subAttendu`) |
| Temps | `exp`, `nbf`, `iat` obligatoires, tolérance d'horloge de 30 s |

**Distinction des erreurs.** Un jeton rejeté (signature, émetteur, client, sujet,
expiration) lève `JetonInvalideException` (401). Une indisponibilité du JWKS
(timeout, erreur réseau) lève `BadGatewayException` (502). Ainsi, une panne
Keycloak ne provoque pas la révocation de sessions saines.

**Données extraites** (`JetonAccesVerifie`) : `sub`, `azp`, `exp`, `iat`, `sid`,
`email`, `preferredUsername`, `rolesRealm`, `scope`.

## 4. Fichiers

| Fichier | Lignes |
|---|---|
| `src/modules/auth/keycloak/token-verifier.service.ts` | +126 / −0 |
| `src/modules/auth/keycloak/token-verifier.service.spec.ts` | +105 / −0 |

## 5. Vérifications

- `tsc --noEmit -p tsconfig.build.json` : OK.
- 7 tests : jeton valide, expiré, mal signé, autre émetteur, autre client,
  sujet différent, panne JWKS → 502.
- Le mock de module de `jose` utilisé dans ces tests s'est révélé instable ; il
  est corrigé par l'[audit 11](11-stabilisation-tests-jwks.md).

## 6. Améliorations possibles

- Vérifier l'audience (`aud`) si un mappeur d'audience est configuré dans Keycloak.
- Exposer une métrique sur les rejets de jetons, par code d'erreur.

## 7. Conclusion

Le BFF ne fait plus confiance à l'horodatage local : chaque jeton utilisé est
authentifié cryptographiquement et rattaché à la session qui le porte.
