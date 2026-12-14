# Audit 12 — Acteurs des mutations via nestjs-cls

> Commit `0435b24` — `feat(audit): track mutation actors via nestjs-cls`
> Branche : `feat/audite` · 2026-12-14 · 14 fichiers, +337 / −27 · complété par `3b51713` (tests)
> Prérequis : commit `b4ce6ce` `feat(audit): add Prisma audit schema and migrations` (colonnes `created_by` / `updated_by`, utilisateur `SYSTEME` id 0)

## 1. Objectif

Les tables métier portent les horodatages et les colonnes `createdBy` /
`updatedBy`. Ce commit alimente ces deux colonnes avec l'utilisateur à l'origine
de chaque mutation (POST, PUT, PATCH, DELETE), en transmettant son identifiant
par un contexte de requête **nestjs-cls**.

## 2. Chaîne de traitement d'une requête

```
Requête HTTP
  └─ ClsMiddleware (nestjs-cls, global, monté en premier)       → ouvre le contexte de requête
      └─ TokenAuthMiddleware (audit 10)                       → vérifie les jetons, req.auth
          └─ AuditActorMiddleware                              → cls[AUDIT_ACTOR_KEY] = req.auth.utilisateur.id
              └─ MutationAuthGuard (global)                    → mutation : authentification + CSRF obligatoires
                  └─ Contrôleur → Use case → Repository
                      └─ Prisma : extension audit → extension soft-delete → PostgreSQL
                                   └─ ajoute createdBy / updatedBy depuis CLS
```

L'ordre `TokenAuthMiddleware` → `AuditActorMiddleware` est déclaré
explicitement dans `AppModule.configure()`. Nest enregistre les middlewares des
modules par distance au module racine ; une déclaration répartie entre
`AuthModule` et `AuditModule` aurait pu faire passer l'audit avant
l'authentification.

## 3. Tâches réalisées

### 3.1 Module `src/infrastructure/audit/`

| Élément | Rôle |
|---|---|
| `AuditModule` | `@Global`. Importe `ClsModule.forRoot({ global: true, middleware: { mount: true } })` |
| `AuditActorMiddleware` | Copie `req.auth.utilisateur.id` dans le contexte CLS |
| `AuditContextService` | Accès typé : `setActorId`, `getActorId`, `creation()`, `modification()` |
| `audit.constants.ts` | `AUDIT_ACTOR_KEY`, `SYSTEM_USER_ID = 0` |
| `audit.extension.ts` | Extension Prisma `createAuditExtension` |

### 3.2 Extension Prisma d'audit

- **Modèles audités** : détectés automatiquement (présence de `createdBy` et
  `updatedBy` dans `<Modèle>ScalarFieldEnum`). Il y en a 19 : Personne, Agent,
  CategorieAgent, Direction, Service, FamilleAgent, Conjoint, Enfant,
  StructureOrganisationnelle, Agence, Attestation, Beneficiaire, Prestataire,
  Lieu, CategoriePrestataire, Role, Groupe, Invitation, Utilisateur.
- **Règles** :

| Opération | Champs renseignés |
|---|---|
| `create` | `createdBy`, `updatedBy` |
| `createMany`, `createManyAndReturn` | `createdBy`, `updatedBy` sur chaque ligne |
| `update` | `updatedBy` |
| `updateMany`, `updateManyAndReturn` | `updatedBy` (couvre aussi `requestDeletion`, `validateDeletion`, `rejectDeletion`) |
| `upsert` | branche `create` : les deux ; branche `update` : `updatedBy` |

- **Entrées checked et unchecked** : Prisma interdit de mélanger des clés
  étrangères scalaires et des relations. Si la donnée contient une relation,
  l'acteur est relié par `createdByUser: { connect: { id } }` ; sinon par la
  colonne scalaire.
- **Priorité de l'appelant** : une valeur explicite (`createdBy`, `createdByUser`…)
  n'est jamais écrasée. Exemple : `Invitation.createdBy`.
- **Sans acteur** (seed, batch, callback de connexion, requête anonyme) : la
  requête n'est pas modifiée et la valeur par défaut SQL `0` (`SYSTEME`)
  s'applique.
- **Ordre des extensions** : `audit` est appliquée avant `soft-delete`
  (`PrismaService`), pour que les changements de statut de suppression soient
  eux aussi tracés.

### 3.3 Repositories : écritures imbriquées

L'extension ne voit que l'opération racine. Les deux écritures imbriquées
existantes sur un modèle audité sont marquées explicitement avec
`AuditContextService` :

| Repository | Écriture | Ajout |
|---|---|---|
| `ConjointRepository.create` | `familleAgent.create` | `...audit.creation()` |
| `ConjointRepository.updateCarteSociale` | `familleAgent.update` | `...audit.modification()` |
| `EnfantRepository.create` | `familleAgent.create` | `...audit.creation()` |
| `EnfantRepository.updateCarteSociale` | `familleAgent.update` | `...audit.modification()` |

### 3.4 Protection des routes de mutation : `MutationAuthGuard`

- Constat : 9 contrôleurs métier (59 routes de mutation) n'avaient aucun guard.
  Une mutation anonyme aurait été attribuée à `SYSTEME`.
- Guard global (`APP_GUARD`) : pour toute méthode autre que GET/HEAD/OPTIONS,
  `req.auth` est obligatoire (sinon 401) et le jeton CSRF est vérifié par
  délégation à `CsrfGuard` (sinon 403).
- Exception possible avec `@MutationPublique()` ; aucune route ne l'utilise
  pour l'instant.
- Les lectures ne sont pas modifiées.

### 3.5 Correction annexe

`Invitation.creeeParId` a été renommé `createdBy` dans le schéma (commit
`b4ce6ce`) ; `InvitationsService` utilisait encore l'ancien nom et la branche ne
compilait pas. Le champ Prisma est corrigé ; l'API continue d'exposer
`creeeParId`.

## 4. Fichiers

| Fichier | Lignes |
|---|---|
| `src/infrastructure/audit/audit.extension.ts` | +107 / −0 |
| `src/infrastructure/audit/audit-context.service.ts` | +45 / −0 |
| `src/infrastructure/audit/audit-actor.middleware.ts` | +22 / −0 |
| `src/infrastructure/audit/audit.module.ts` | +16 / −0 |
| `src/infrastructure/audit/audit.constants.ts` | +9 / −0 |
| `src/infrastructure/prisma/prisma.service.ts` | +12 / −3 |
| `src/app.module.ts` | +23 / −2 |
| `src/modules/auth/guards/mutation-auth.guard.ts` | +48 / −0 |
| `src/modules/auth/auth.module.ts` | +6 / −14 |
| `src/modules/agent-family/repositories/conjoint.repository.ts` | +15 / −3 |
| `src/modules/agent-family/repositories/enfant.repository.ts` | +15 / −3 |
| `src/modules/securite/invitations/invitations.service.ts` | +2 / −2 |
| `package.json`, `package-lock.json` | dépendance `nestjs-cls` ^7.1.0 |

> **Écart constaté lors de l'audit** : les tests (11 cas) ont été écrits et
> exécutés pour ce commit, mais placés dans `test/`, dossier ignoré par Git
> (`.gitignore : /test`). Ils n'étaient donc pas versionnés. Le commit `3b51713`
> (`test(audit): version audit extension and CLS context tests`, +123 / −0) les
> déplace dans `src/infrastructure/audit/audit.extension.spec.ts`.

## 5. Vérifications

- `tsc --noEmit -p tsconfig.build.json` : OK.
- `vitest run` : 31/31 OK.
- Tests de l'extension : création, mode checked (`connect`), modification
  (`updatedBy` seul), `createMany`, `updateMany`, `upsert`, priorité d'une valeur
  explicite, aucun changement sans acteur ou sur un modèle non audité.
- Tests du contexte CLS : lecture de l'acteur, isolation de deux requêtes
  concurrentes, absence d'acteur hors contexte.
- **Non vérifié** : démarrage de l'application sur une base réelle. Les
  migrations d'audit ne sont pas appliquées (voir
  `taches-restantes-tracabilite.md`).

## 6. Risques et limites

| Risque | Mesure |
|---|---|
| Nouvelle écriture imbriquée non marquée | Le défaut `SYSTEME` s'applique sans erreur. À vérifier en revue de code ; voir `AuditContextService.creation()/modification()` |
| SQL brut (`$executeRaw`) | Non couvert par l'extension ; à marquer manuellement |
| Changement de contrat HTTP | Toutes les mutations exigent désormais une session et `X-CSRF-Token` : voir l'[audit 13](13-impacts-frontend.md) |
| Ordre des middlewares | Centralisé dans `AppModule` ; ne pas réenregistrer `TokenAuthMiddleware` ailleurs |

## 7. Conclusion

Toute mutation authentifiée sur un modèle audité enregistre son auteur, sans
code dupliqué dans les 19 repositories. Les écritures sans utilisateur restent
attribuées à `SYSTEME`, conformément à la migration.
