# Audit global du backend (memoire-bd)

Date : 16/12/2026. Branche analysée : `feat/notification`.

Ce document sert à trois choses :

1. savoir **quoi apprendre** pour maîtriser les technologies du projet ;
2. savoir **quoi améliorer** dans ce code, par ordre de priorité ;
3. savoir **quelles erreurs éviter** dans les prochains projets.

Chaque constat renvoie à un fichier réel du dépôt, pour que tu puisses aller le lire.

---

## 1. Vue d'ensemble

| Élément | Valeur |
|---|---|
| Fichiers TypeScript (hors `generated`) | environ 276 |
| Modules métier | 17 (`src/modules/*`) |
| Fichiers de tests | 14, 119 tests |
| Modules sans aucun test | agent, agent-category, agent-family, attestation, beneficiary, location, organizational-structure, personne, provider, provider-category, securite |
| Lint (`npm run lint`) | 0 erreur, 4 avertissements |

Organisation : un dossier par fonctionnalité, découpé en `controller` → `use-cases` → `repositories` → Prisma, avec `dtos`, `mappers` et `types`. C'est une architecture en couches propre, et la base est saine.

---

## 2. Ce qui est bien fait (à garder dans tes futurs projets)

- **Découpage par cas d'usage** (`agent.save.ts`, `agent.update.ts`…). Une classe correspond à une intention métier : c'est facile à lire, à tester et à faire évoluer.
- **Transaction passée aux repositories** (`tx?: DbClient` dans `agent.repository.ts`). Le use case décide de la frontière transactionnelle et les repositories ne font que lire et écrire. C'est le pattern *Unit of Work*, sous une forme légère.
- **Traduction des erreurs Prisma** par un décorateur de classe (`@HandlePrismaErrors()`, `common/errors/prisma-error.translator.ts`). Les contrôleurs ne voient jamais d'erreur Prisma brute.
- **Validation de la configuration au démarrage** (`common/settings/env.validator.ts`, envalid) : l'application refuse de démarrer si une variable manque.
- **Contexte de requête** par `nestjs-cls` (`infrastructure/audit`) : l'auteur d'une action est connu partout sans devoir le passer en paramètre.
- **Journal par triggers PostgreSQL** : impossible à contourner depuis le code.
- **BFF d'authentification** : le navigateur n'a jamais de jeton, seulement un cookie httpOnly et un jeton CSRF.
- **Tests d'intégration sur PGlite** (`notification.integration.spec.ts`) : une vraie base PostgreSQL en mémoire, avec toutes les migrations, sans Docker.
- **Tests « de garde »** (`notification-routes.spec.ts`) : un test qui échoue si un développeur oublie d'annoter une nouvelle route. C'est une excellente habitude.
- **Outbox transactionnelle** pour les notifications : c'est le bon pattern dès qu'une écriture en base doit déclencher un message.

---

## 3. Améliorations, par priorité

### 3.1 Critique : l'autorisation des routes métier

**Constat**
- `MutationAuthGuard` (`auth/guards/mutation-auth.guard.ts`) laisse passer **toutes les requêtes GET, HEAD et OPTIONS**, et le middleware `TokenAuthMiddleware` laisse passer une requête sans cookie. Les lectures métier (`GET /agents`, `/beneficiaires`, `/prestataires`…) sont donc **accessibles sans être connecté**.
- `@RequirePermissions` n'est utilisé que dans `securite`, `journal`, `suppression` et `utilisateur`. Sur les routes agents, prestataires, bénéficiaires, attestations et référentiels, **tout utilisateur connecté peut tout modifier**, quel que soit son rôle.

Pour une application qui manipule des données médicales et personnelles, c'est la première chose à corriger.

**Correction proposée**
1. Inverser la logique : un guard global qui **exige une session sur toutes les routes**, avec un décorateur `@Public()` pour les rares exceptions (`/auth/login`, `/auth/callback`). On parle de *deny by default*.
2. Ajouter `@RequirePermissions('agents.lire')`, `@RequirePermissions('agents.modifier')`… sur chaque route métier.
3. Écrire un test du même type que `notification-routes.spec.ts`, qui échoue si une route n'a ni `@Public()` ni `@RequirePermissions()`.

### 3.2 Haute : `/test` est dans le `.gitignore`

**Constat** : le `.gitignore` contient `/test`, alors que `test/infrastructure/prisma/soft-delete.extension.spec.ts` est suivi par git, parce qu'il a été ajouté de force. Tout nouveau test placé dans `test/` sera **ignoré sans aucun avertissement**.

**Correction** : retirer `/test` du `.gitignore`, ou décider que les tests vivent à côté du code (`*.spec.ts` dans `src/`, la convention majoritaire du projet) et déplacer ce fichier.

### 3.3 Haute : couvrir les use cases par des tests

**Constat** : 11 modules n'ont aucun test, dont les plus métier (agents, attestations, prestataires).

**Correction** : un test par use case suffit pour commencer.
- Test unitaire : repositories simulés (`vi.fn()`), on vérifie les règles. Par exemple, un agent `RETRAITE` reçoit le type `AGENT_RETRAITE`.
- Test d'intégration sur PGlite, en réutilisant la mise en place de `notification.integration.spec.ts`, pour les écritures qui touchent plusieurs tables.

Objectif réaliste : chaque use case a au moins un test du cas nominal et un test d'erreur.

### 3.4 Moyenne : répétition autour des notifications

**Constat** : chaque use case répète le même schéma :

```ts
await this.prisma.$transaction(async (tx) => {
  // ... travail métier
  await this.notifications.enregistrer({...}, tx);
});
this.notifications.publier();
```

`NotificationService.executerEtNotifier()` existe déjà, mais n'est pas utilisé partout. Le risque : un développeur oublie `publier()`. La notification part quand même grâce au filet de 3 s, mais en retard.

**Correction** : n'utiliser que `executerEtNotifier`, ou créer un petit service `UnitOfWork.run(fn)` qui ouvre la transaction, collecte les événements et publie après le `COMMIT`.

### 3.5 Moyenne : services trop longs

| Fichier | Lignes |
|---|---|
| `suppression/demande-suppression.service.ts` | 655 |
| `utilisateur/utilisateur.service.ts` | 627 |
| `auth/session/session.service.ts` | 464 |
| `infrastructure/prisma/extension/soft-delete.extension.ts` | 410 |

Au-delà de 250 à 300 lignes, un service fait souvent plusieurs choses. Découpe par intention, comme pour `agent` : `demander`, `approuver`, `rejeter`, `annuler` dans des fichiers séparés. `graphe-suppression.ts`, déjà extrait en domaine pur, montre la bonne direction.

### 3.6 Moyenne : une seule langue pour le code

Le code mélange l'anglais (`SaveAgentUseCase`, `findByMatricule`, `execute`) et le français (`enregistrer`, `publier`, `executerEtNotifier`, `RequeteAuthentifiee`). Choisis une règle et écris-la dans le README. Par exemple : **code en anglais, textes affichés à l'utilisateur en français**. Le mélange ralentit la lecture et la recherche (« c'était `find` ou `trouver` ? »).

### 3.7 Basse : petites corrections

- **Égalités lâches** : 17 occurrences de `==` / `!=`, par exemple `input.backOfficeFrontOffice == 'RETRAITE'` dans `agent.save.ts`. Utilise `===` partout et active la règle `eqeqeq` dans `.oxlintrc.json`.
- **`any` sur des internes de Prisma** (`soft-delete.extension.ts` : `(base as any)._runtimeDataModel`). Une propriété préfixée par `_` est privée : elle peut casser à la prochaine version de Prisma. Isole ces accès dans une seule fonction commentée, couverte par un test, pour qu'une montée de version casse un test plutôt que la production.
- **`main.ts` lit `process.env.PORT`** au lieu de `env.PORT` : c'est la seule variable qui échappe au validateur.
- **Avertissements du lint** : il en reste 4 (spread d'instance de classe, `sort()` sans comparateur, méthode non liée). Vise zéro avertissement, sinon on ne remarque plus les nouveaux.
- **Fichiers à la racine** : `AUDIT_AUTHENTIFICATION.md` et `diagramme-classes-conception.svg` seraient mieux rangés dans `docs/`.
- **Fichier uploadé hors transaction** : dans `AgentController.create`, l'image est écrite sur disque avant la transaction et supprimée si la transaction échoue. C'est une compensation correcte, mais un arrêt brutal du serveur entre les deux laisse un fichier orphelin. Un nettoyage périodique des fichiers non référencés compléterait le dispositif.

---

## 4. Outils pour gagner du temps

| Besoin | Outil | Gain |
|---|---|---|
| Vérifier avant chaque commit | **husky + lint-staged** : `oxlint`, `prettier` et `tsc` sur les fichiers modifiés | Plus de commit cassé, plus de débat de formatage |
| Vérifier à chaque push | **GitHub Actions** : `npm ci`, `lint`, `build`, `test` | Erreurs vues avant la fusion ; il n'y a aujourd'hui aucune CI |
| Mettre à jour les dépendances | **Dependabot** avec `package-ecosystem: npm` (aujourd'hui, seul `devcontainers` est suivi) | Failles et montées de version proposées automatiquement |
| Messages de commit homogènes | **commitlint** (convention déjà suivie : `feat(...)`, `fix(...)`) | Changelog généré automatiquement |
| Créer un module CRUD | **Plop** ou un schematic Nest maison : génère controller, use cases, repository, DTO, mapper et spec | Les modules référentiels se ressemblent tous : une heure gagnée par module |
| Explorer la base | `npx prisma studio` | Voir et éditer les données sans SQL |
| Tester l'API à la main | Swagger (`/docs`), ou **Bruno** / REST Client avec des fichiers versionnés | Scénarios rejouables et partagés |
| Tests | Extension **Vitest** de VS Code, `npm run test:watch`, `npm run test:cov` | Relancer un test d'un clic, voir ce qui n'est pas couvert |
| Débogage | `npm run start:debug` + configuration VS Code « Attach » | Points d'arrêt au lieu de `console.log` |

---

## 5. Erreurs à éviter dans tes futurs projets

1. **Sécurité « par oubli »** : n'écris jamais un guard qui laisse passer par défaut. Commence par tout fermer, puis ouvre explicitement.
2. **Coder d'abord, tester ensuite** : les modules écrits sans tests n'en ont jamais reçu. Écris au moins le test du cas nominal en même temps que le use case.
3. **Effets de bord hors transaction** : un envoi de message, un e-mail ou un fichier écrit pendant une transaction qui peut encore échouer produit des incohérences. Utilise l'outbox (comme pour les notifications) ou la compensation.
4. **Dépendre des internes d'une bibliothèque** (`_runtimeDataModel`) sans test qui le détecte.
5. **Ignorer les avertissements** du lint et du build : ils finissent par masquer les vrais problèmes.
6. **Configuration lue à plusieurs endroits** : `process.env` ne doit apparaître que dans le validateur.
7. **Fichiers fourre-tout** : quand un fichier dépasse 300 lignes, demande-toi quelles responsabilités en sortir.
8. **Conventions implicites** (langue, nommage, emplacement des tests) : écris-les dans le README dès le premier jour.

---

## 6. Ce qu'il faut apprendre, et où le voir dans le projet

Ordre conseillé : du socle vers les sujets avancés.

| # | Sujet | Ce qu'il faut maîtriser | Où le voir ici |
|---|---|---|---|
| 1 | **TypeScript** | Types utilitaires (`Omit`, `Partial`, `Record`), génériques, unions discriminées, `satisfies`, `as const`, différence entre `type` et `interface` | `agent.types.ts`, `notification.registry.ts` (générique `crud<P>`) |
| 2 | **JavaScript asynchrone** | Promesses, `async`/`await`, `Promise.all`, gestion des erreurs, ne jamais oublier un `await` (règle `no-floating-promises` activée) | Tous les use cases |
| 3 | **NestJS : bases** | Modules, providers, injection de dépendances, contrôleurs, DTO avec `class-validator`, `ValidationPipe` | `agent.module.ts`, `agent.controller.ts`, `main.ts` |
| 4 | **NestJS : cycle de requête** | Middleware → Guard → Interceptor → Pipe → Handler → Filter. Savoir où placer quoi | `token-auth.middleware.ts`, `mutation-auth.guard.ts`, `image-upload.interceptor.ts`, `application-exception.filter.ts` |
| 5 | **Décorateurs et métadonnées** | `SetMetadata`, `Reflector`, décorateurs de classe et de méthode | `notifier.decorator.ts`, `require-permissions.decorator.ts`, `handle-prisma-errors.decorator.ts` |
| 6 | **Prisma** | Schéma, relations, migrations, `$transaction` interactive, extensions de client | `prisma/models/*`, `prisma/migrations/*`, `soft-delete.extension.ts` |
| 7 | **PostgreSQL** | Index, contraintes `CHECK`, triggers, verrous (`FOR UPDATE SKIP LOCKED`, `pg_try_advisory_xact_lock`), niveaux d'isolation | Migrations du journal et des notifications, `notification-relais.service.ts` |
| 8 | **Authentification** | OAuth 2 / OpenID Connect (flux *authorization code* + PKCE), JWT et JWKS, cookies `httpOnly`/`SameSite`, CSRF, BFF | `docs/feat/authentification/README.md`, `keycloak-oidc.service.ts`, `token-verifier.service.ts` |
| 9 | **Autorisation** | RBAC : rôles, groupes, permissions ; *deny by default* | `securite/*` |
| 10 | **Messagerie** | RabbitMQ : échanges, files, fanout, confirmations, messages persistants ; livraison au moins une fois et idempotence | `infrastructure/messaging/*`, `notification-consumer.service.ts` |
| 11 | **Temps réel** | SSE, comparé à WebSocket et au long polling ; RxJS `Observable` | `flux-notifications.*` |
| 12 | **Tests** | Vitest, mocks (`vi.fn`, `vi.spyOn`), tests unitaires et d'intégration, base en mémoire, pyramide des tests | `*.spec.ts`, surtout `notification.integration.spec.ts` |
| 13 | **Docker** | Images, conteneurs, volumes, réseaux, `docker compose`, devcontainers | `.devcontainer/*` |
| 14 | **Git** | Branches de fonctionnalité, commits conventionnels, `rebase`, revue de code | Historique du dépôt |

### Design patterns présents dans le code

| Pattern | Où | À retenir |
|---|---|---|
| Repository | `*/repositories/*.repository.ts` | Isole l'accès aux données |
| Use Case / Command | `*/use-cases/*` | Une classe correspond à une intention métier |
| Unit of Work | `$transaction` + `tx` passé aux repositories | Une frontière transactionnelle unique |
| Mapper / DTO | `*/mappers`, `*/dtos` | Le modèle de base ne sort jamais tel quel de l'API |
| Decorator | `@HandlePrismaErrors`, `@Notifier`, `@RequirePermissions` | Comportement transversal sans toucher au métier |
| Dependency Injection | Partout (NestJS) | Rend le code testable |
| Strategy / Adapter | `EventPublisher` (abstrait) → `RabbitmqPublisher` | Changer de courtier sans toucher aux use cases |
| Transactional Outbox | `notification-relais.service.ts` | Écrire en base et publier un message de façon cohérente |
| Publish/Subscribe | Échange fanout RabbitMQ | Plusieurs consommateurs indépendants |
| Registry | `notification.registry.ts` | Toute la configuration des types au même endroit |
| Backend For Frontend | `modules/auth` | Le navigateur ne manipule jamais de jetons |

### Ressources

- Documentation officielle de NestJS, en particulier *Fundamentals* et *Security*.
- Documentation de Prisma : *Transactions*, *Client extensions*.
- OWASP Top 10 et *OWASP ASVS*, pour la sécurité des API.
- *Designing Data-Intensive Applications* (Martin Kleppmann), pour les transactions, les messages et la cohérence.
- microservices.io : les pages *Transactional outbox* et *Idempotent consumer*.
- *Clean Code* et *Refactoring* (Martin Fowler), pour le style.

---

## 7. Plan d'action proposé

| Ordre | Action | Effort |
|---|---|---|
| 1 | Guard *deny by default* + `@RequirePermissions` sur toutes les routes métier + test de garde | 1 à 2 jours |
| 2 | Corriger le `.gitignore` (`/test`) | 5 min |
| 3 | CI GitHub Actions + husky/lint-staged + Dependabot npm | une demi-journée |
| 4 | Un test par use case des modules agent, attestation, prestataire | 2 à 3 jours |
| 5 | `executerEtNotifier` partout, `eqeqeq`, `env.PORT`, zéro avertissement | une demi-journée |
| 6 | Découper `demande-suppression.service.ts` et `utilisateur.service.ts` | 1 jour |
| 7 | Fixer et écrire la convention de langue | au fil de l'eau |
