# Audit 11 — Stabilisation des tests du vérificateur de jetons

> Commit `0d24b29` — `test(auth): make JWKS source overridable to stabilize verifier tests`
> Branche : `develop` (propagé sur `feat/audite` et `feat/soft-delete`) · 2026-12-14 · 2 fichiers, +15 / −18

## 1. Constat

Les tests de l'[audit 09](09-verification-jetons.md) remplaçaient le module
`jose` par `vi.mock`. Le remplacement ne s'appliquait pas toujours : le service
interrogeait alors le vrai JWKS (`fetch failed` → 502). Selon l'exécution, on
obtenait 6 échecs ou 0. L'instabilité perturbait aussi un autre fichier de test
(`soft-delete.extension.spec.ts`).

## 2. Correction

- `TokenVerifierService` construit sa source de clés dans une méthode protégée
  `creerJwks()`.
- Le test utilise une sous-classe `VerificateurDeTest` qui renvoie un JWKS local
  (`createLocalJWKSet`), ou simule `JWKSTimeout`.
- Le mock de module est supprimé.

Le comportement en production est inchangé.

## 3. Fichiers

| Fichier | Lignes |
|---|---|
| `src/modules/auth/keycloak/token-verifier.service.ts` | +4 / −3 |
| `src/modules/auth/keycloak/token-verifier.service.spec.ts` | +11 / −15 |

## 4. Vérifications

- Suite complète exécutée 4 fois de suite : 31/31 tests OK à chaque fois.

## 5. Conclusion

Les tests ne dépendent plus du réseau ni de l'ordre de chargement des modules.
