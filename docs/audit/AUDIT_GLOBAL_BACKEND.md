# Audit global du backend (memoire-bd)

Date : 16/12/2026. Branche analysée : `develop` (après la fusion de `feat/notification`).
Méthode : lecture du code, de la configuration et du schéma Prisma, puis `npm run lint`, `npm test` et `npm audit --omit=dev`. L'application n'a pas été attaquée en conditions réelles : les constats de sécurité viennent de la lecture du code et devront être confirmés par un test (§ 9).

L'audit du frontend se trouve dans `memoire-fd/docs/audit/AUDIT_GLOBAL_FRONTEND.md`.

## Sommaire

1. Échelle de priorité
2. Synthèse des constats
3. P0 : à corriger avant toute mise en production
4. P1 : à corriger avant la première version livrée
5. P2 : dette à résorber dans les prochains sprints
6. P3 : confort et style
7. Points forts à garder
8. Revue par domaine (ce qui a été vérifié)
9. Comment vérifier les corrections
10. Outils pour gagner du temps
11. Erreurs à éviter dans les futurs projets
12. Ce qu'il faut apprendre
13. Plan d'action

---

## 1. Échelle de priorité

| Niveau | Signification | Délai |
|---|---|---|
| **P0** | Faille exploitable ou risque de fuite de données personnelles ou médicales. Bloque la mise en production. | Immédiat |
| **P1** | Risque sérieux de sécurité, de fiabilité ou de régression. Bloque une version livrée. | Avant la première version |
| **P2** | Dette qui ralentit ou fragilise, sans danger immédiat. | Prochains sprints |
| **P3** | Style, lisibilité, confort. | Au fil de l'eau |

---

## 2. Synthèse des constats

| ID | Prio | Domaine | Constat |
|---|---|---|---|
| B-01 | P0 | Configuration | Secrets et réglages de développement utilisés par défaut en production (clé de chiffrement des sessions, secrets Keycloak, mot de passe de la base, cookie non `Secure`) |
| B-02 | P0 | Contrôle d'accès | Lectures métier accessibles sans être connecté, y compris les images des cartes professionnelles — **corrigé le 17/12/2026** (§ 14) |
| B-03 | P0 | Contrôle d'accès | Mutations métier sans contrôle de permission : tout utilisateur connecté peut tout modifier — **corrigé pour les routes le 17/12/2026** (§ 14) |
| B-04 | P0 | Dépendances | 13 vulnérabilités dans les dépendances de production, dont 1 critique et 10 hautes |
| B-05 | P1 | En-têtes HTTP | Aucun en-tête de sécurité (pas de `helmet`) |
| B-06 | P1 | Abus | Aucune limitation de débit (connexion, uploads, génération de PDF) — **partiel** : connexion Keycloak protégée (§ 14) |
| B-07 | P1 | Exposition | Swagger `/docs` publié sans condition, y compris en production |
| B-08 | P1 | Performance | Listes sans pagination : 37 `findMany`, seuls 4 modules paginent |
| B-09 | P1 | Qualité | 11 modules métier sans aucun test |
| B-10 | P1 | Qualité | `/test` dans le `.gitignore` : les nouveaux tests placés là sont ignorés sans avertissement |
| B-11 | P1 | Livraison | Ni CI, ni hook de pré-commit ; Dependabot ne suit pas npm |
| B-12 | P1 | Exploitation | Pas de route de santé, pas de Dockerfile de production |
| B-13 | P2 | Données | Les sessions expirées ne sont jamais supprimées |
| B-14 | P2 | Données | Clés étrangères sans index (prestataire, structure, utilisateur…) |
| B-15 | P2 | Observabilité | Journaux non structurés, sans identifiant de corrélation |
| B-16 | P2 | PDF | Chromium lancé avec `--no-sandbox` |
| B-17 | P2 | Fichiers | Type d'image à vérifier sur le contenu ; fichiers orphelins possibles |
| B-18 | P2 | Conception | Répétition `enregistrer` + `publier` dans chaque use case |
| B-19 | P2 | Conception | Services trop longs (jusqu'à 655 lignes) |
| B-20 | P2 | Robustesse | Accès à des internes privés de Prisma (`_runtimeDataModel`) |
| B-21 | P3 | Style | Mélange de l'anglais et du français dans le code |
| B-22 | P3 | Style | `==` / `!=` (17 fois), 4 avertissements du lint, `process.env.PORT` lu hors du validateur |
| B-23 | P3 | Rangement | Fichiers de documentation à la racine ; faute dans `attesatation-pdf.service.ts` |

---

## 3. P0 : à corriger avant toute mise en production

### B-01 Secrets de développement utilisés en production

**Constat** (`src/common/settings/env.validator.ts`) : envalid applique `default` **dans tous les environnements**. Si une variable manque sur le serveur, l'application démarre quand même avec :

| Variable | Valeur par défaut | Conséquence |
|---|---|---|
| `SESSION_ENCRYPTION_KEY` | `AAAA…A` (clé publique, visible dans le dépôt) | Les jetons Keycloak stockés en session sont chiffrés avec une clé connue de tous |
| `KEYCLOAK_BFF_CLIENT_SECRET` / `KEYCLOAK_ADMIN_CLIENT_SECRET` | `dev-bff-secret` / `dev-admin-secret` | Secrets devinables |
| `DB_USER` / `DB_PASSWORD` | `postgres` / `postgres` | Compte superutilisateur, mot de passe trivial |
| `SESSION_COOKIE_SECURE` | `false` | Cookie de session envoyé aussi en HTTP non chiffré |
| `NODE_ENV` | `development` | Un oubli suffit à faire tourner la production en mode développement |

**Correction**
- Remplacer `default` par `devDefault` pour tous les secrets. Avec `devDefault`, envalid refuse de démarrer en production si la variable manque.
- Rendre `NODE_ENV` obligatoire, sans valeur par défaut.
- En production, refuser de démarrer si `SESSION_COOKIE_SECURE` vaut `false`.
- Générer la clé avec `openssl rand -base64 32` et la ranger dans un gestionnaire de secrets, jamais dans git.
- Créer un utilisateur PostgreSQL dédié à l'application, sans droits de superutilisateur.

### B-02 Lectures métier accessibles sans connexion

**Constat**
- `MutationAuthGuard` (`auth/guards/mutation-auth.guard.ts`) laisse passer toutes les méthodes `GET`, `HEAD` et `OPTIONS`.
- `TokenAuthMiddleware` laisse passer une requête sans cookie (`if (cookie === undefined) return suivant()`).

Résultat : sans être connecté, on peut lire les agents, leurs familles, les bénéficiaires, les prestataires et les attestations. On peut aussi télécharger les **images des cartes professionnelles** (`GET /agents/:matricule/card`). Comme le matricule est un entier, il suffit d'essayer les numéros un par un pour tout récupérer.

Ce sont des données personnelles et médicales : c'est la faille la plus grave du projet.

**Correction** : *deny by default*.
1. Un guard global (`APP_GUARD`) exige une session valide sur **toutes** les routes, lectures comprises.
2. Un décorateur `@Public()` ouvre explicitement les rares routes publiques (`/auth/login`, `/auth/callback`, `/health`).
3. Un test parcourt toutes les routes et échoue si l'une d'elles n'est pas protégée (même principe que `notification-routes.spec.ts`).

### B-03 Mutations métier sans contrôle de permission

**Constat** : `@RequirePermissions` n'est utilisé que dans `securite`, `journal`, `suppression` et `utilisateur`. Les routes agents, familles, bénéficiaires, prestataires, attestations, lieux, catégories et structures exigent une session, mais **aucune permission**. Un utilisateur au rôle le plus restreint peut créer ou modifier n'importe quel agent.

Le frontend masque certains menus (`RequirePermission.tsx`), mais **masquer un bouton n'est pas une protection** : il suffit d'appeler l'API directement.

**Correction**
- Définir une permission par ressource et par action dans `permission-catalog.ts` : `agents.lire`, `agents.modifier`, `attestations.valider`…
- Les poser sur chaque route avec `@RequirePermissions`.
- Étendre le test de B-02 : une route ni `@Public()` ni `@RequirePermissions()` fait échouer la suite.
- Vérifier aussi le **contrôle au niveau de l'objet** : par exemple, une attestation ne doit être validée que par quelqu'un qui en a le droit, et pas par son demandeur.

### B-04 Dépendances vulnérables

**Constat** : `npm audit --omit=dev` signale 13 vulnérabilités en production.

| Gravité | Paquet | Problème |
|---|---|---|
| Critique | `cross-spawn` | Injection de commande sous Windows |
| Haute | `multer`, `body-parser` | Déni de service (uploads, corps compressés) |
| Haute | `ws`, `source-map-js`, `deepmerge-ts`, `effect` | Déni de service ou ReDoS |
| Haute | `@nestjs/platform-express`, `prisma`, `@prisma/config` | Via les paquets ci-dessus |
| Haute | `mysql2` | Tiré par l'outillage Prisma |
| Moyenne | `qs`, `fast-uri` | DoS, usurpation de schéma d'URI |

**Correction** : `npm audit fix`, puis relancer `lint`, `build` et `test`. Ensuite, Dependabot sur npm et `npm audit --omit=dev --audit-level=high` en CI pour ne plus laisser passer de faille connue.

---

## 4. P1 : à corriger avant la première version livrée

### B-05 Aucun en-tête de sécurité

**Constat** : ni `helmet` ni en-têtes posés à la main. Il manque notamment :
- `Content-Security-Policy` ;
- `X-Content-Type-Options: nosniff`, important puisque l'API sert des images et des PDF ;
- `X-Frame-Options` ou `frame-ancestors`, contre le *clickjacking* ;
- `Strict-Transport-Security`, en HTTPS ;
- `Referrer-Policy`.

Express annonce aussi sa présence avec `X-Powered-By`.

**Correction** : `app.use(helmet())` dans `main.ts` et `main-notifications.ts`. Pour une API JSON, la politique par défaut de helmet convient. Il faut seulement autoriser Swagger s'il reste actif (B-07).

### B-06 Aucune limitation de débit

**Constat** : pas de `@nestjs/throttler`. Sont donc exposés sans limite :
- l'essai de matricules en série (B-02) ;
- les uploads, qui chargent l'image entière en mémoire (`memoryStorage`) ;
- la génération de PDF : chaque demande ouvre une page Chromium, ce qui coûte cher en mémoire et en CPU ;
- les routes `/auth/*`.

**Correction** : `ThrottlerModule` global (par exemple 100 requêtes par minute et par IP), avec des limites plus strictes sur `/auth/*`, les uploads et les PDF. Derrière un reverse proxy, activer `app.set('trust proxy', 1)` pour que l'IP comptée soit celle du client.

### B-07 Swagger exposé en production

**Constat** : `SwaggerModule.setup('docs', …)` s'exécute sans condition dans `main.ts`. La carte complète de l'API est publique.

**Correction** : n'activer `/docs` que si `env.NODE_ENV !== 'production'`, ou le placer derrière une session et une permission. Le script `openapi:export` continue de fonctionner pour générer les types du frontend.

### B-08 Listes sans pagination

**Constat** : 37 appels `findMany` dans les modules ; seuls le journal, les notifications et les demandes de suppression utilisent `take`/`skip` ou un curseur. `GET /agents` renvoie donc **toute la table**, avec les jointures. Le temps de réponse et la mémoire augmentent avec le volume, et une seule requête peut coûter cher (déni de service).

**Correction** : un DTO commun `PaginationQueryDto` (`taille` bornée à 100 par exemple, et `curseur` ou `page`), utilisé par toutes les listes. Le frontend pagine déjà côté client avec `DataTable` : il suffira de passer à une pagination côté serveur.

### B-09 Modules métier sans tests

**Constat** : 119 tests, mais aucun dans agent, agent-category, agent-family, attestation, beneficiary, location, organizational-structure, personne, provider, provider-category et securite.

**Correction** :
- un test unitaire par use case (repositories simulés), cas nominal et cas d'erreur ;
- un test d'intégration sur PGlite pour les écritures qui touchent plusieurs tables (création d'un agent = personne + agent + bénéficiaire) ;
- un test d'accès par module : sans session → 401, sans permission → 403.

### B-10 `/test` ignoré par git

**Constat** : le `.gitignore` contient `/test`. Le fichier `test/infrastructure/prisma/soft-delete.extension.spec.ts` est suivi uniquement parce qu'il a été ajouté de force. Tout nouveau fichier placé dans `test/` disparaîtra du dépôt sans prévenir.

**Correction** : retirer la ligne, ou déplacer ce test dans `src/` (la convention majoritaire : `*.spec.ts` à côté du code).

### B-11 Ni CI ni garde-fous locaux

**Constat** : pas de workflow GitHub Actions, pas de husky. `.github/dependabot.yml` ne suit que l'écosystème `devcontainers`.

**Correction** : voir § 10. Un workflow `lint` + `build` + `test` + `npm audit` sur chaque pull request, et lint-staged en pré-commit.

### B-12 Rien pour l'exploitation

**Constat**
- Aucune route de santé : un orchestrateur ou un load balancer ne peut pas savoir si l'API, la base et RabbitMQ répondent.
- Le seul Dockerfile est celui du devcontainer.
- L'arrêt propre (`enableShutdownHooks`) est en place, c'est bien.

**Correction**
- `@nestjs/terminus` avec `/health/live` (le processus répond) et `/health/ready` (base de données + RabbitMQ).
- Un Dockerfile multi-étapes : construction, puis image finale minimale, sans les dépendances de dev, exécutée sous un utilisateur non `root`.

---

## 5. P2 : dette à résorber dans les prochains sprints

### B-13 Sessions expirées jamais supprimées

La table `session` grossit indéfiniment : aucune tâche ne supprime les sessions expirées ou révoquées. Il faut ajouter une purge `@Cron`, sur le modèle de `notification-purge.service.ts` (verrou consultatif compris).

### B-14 Index manquants sur les clés étrangères

PostgreSQL **n'indexe pas automatiquement** les clés étrangères. Plusieurs modèles n'ont aucun `@@index` : `prestataire.prisma`, `structure.organisationnelle.prisma`, `direction.prisma`, `utilisateur.prisma`. Les jointures et les `ON DELETE` y feront des parcours complets de table quand le volume augmentera.

Méthode : lister les colonnes de clés étrangères et les filtres fréquents, ajouter `@@index`, puis vérifier avec `EXPLAIN ANALYZE`.

### B-15 Journaux non structurés

`Logger` de Nest en texte libre, utilisé dans 16 fichiers, sans identifiant de requête. En production, impossible de suivre une requête de bout en bout.

**Correction**
- `nestjs-pino` : journaux JSON, avec un identifiant de corrélation stocké dans le contexte CLS déjà en place.
- Masquer les cookies et les en-têtes `Authorization`.
- Espacer le journal d'erreur du relais de notifications quand la base est injoignable : aujourd'hui, une ligne toutes les 3 s.

### B-16 Chromium sans bac à sable

`attesatation-pdf.service.ts` et `journal-pdf.service.ts` lancent Puppeteer avec `--no-sandbox`. Le HTML est produit par Handlebars avec échappement (les `{{…}}` sont échappés), donc une injection est peu probable. Mais si elle se produisait, Chromium tournerait sans isolation.

**Correction** : conteneur dédié à la génération de PDF, utilisateur non `root`, et bac à sable activé si l'hôte le permet. Bloquer aussi les requêtes réseau de la page (`page.setRequestInterception`), pour que le HTML ne puisse rien charger de l'extérieur.

### B-17 Fichiers déposés

- Le type d'image est contrôlé par `FileTypeValidator` puis par la table `IMAGE_EXTENSION_BY_MIME`. Il faut **vérifier par un test** que la validation lit bien les premiers octets du fichier et pas seulement le type annoncé par le navigateur. Les PDF, eux, sont bien contrôlés sur leur signature `%PDF-`.
- La protection contre la traversée de répertoire (`openImage` : `full.startsWith(root + sep)`) est correcte.
- Un fichier est écrit **avant** la transaction et supprimé si elle échoue. Un arrêt brutal du serveur entre les deux laisse un fichier orphelin. Une purge périodique des fichiers non référencés en base règle ce cas.

### B-18 Répétition autour des notifications

Chaque use case enchaîne `$transaction` → `enregistrer(…, tx)` → `publier()`. `executerEtNotifier()` existe déjà, mais n'est pas utilisé partout. Un `publier()` oublié retarde la notification de 3 s, sans erreur visible. Utiliser `executerEtNotifier` partout, ou un service `UnitOfWork.run(fn)`.

### B-19 Services trop longs

| Fichier | Lignes |
|---|---|
| `suppression/demande-suppression.service.ts` | 655 |
| `utilisateur/utilisateur.service.ts` | 627 |
| `auth/session/session.service.ts` | 464 |
| `infrastructure/prisma/extension/soft-delete.extension.ts` | 410 |

Découper par intention, comme pour `agent` : un fichier par cas d'usage (`demander`, `approuver`, `rejeter`, `annuler`).

### B-20 Dépendance à des internes de Prisma

`soft-delete.extension.ts` lit `(base as any)._runtimeDataModel` et `(Prisma as any)[…ScalarFieldEnum]`. Ces propriétés privées peuvent changer à la prochaine version de Prisma. Les isoler dans une seule fonction commentée, couverte par un test : une montée de version cassera alors un test plutôt que la production.

### Note : limite d'échelle du temps réel

Chaque instance du service SSE reçoit **tous** les messages (échange fanout) et filtre ensuite. C'est simple et suffisant pour ce volume. Au-delà de quelques milliers d'utilisateurs connectés, il faudrait router les messages par utilisateur (échange `direct` ou `topic`).

---

## 6. P3 : confort et style

- **B-21 Langue** : choisir une règle (par exemple, code en anglais et textes affichés en français) et l'écrire dans le README.
- **B-22**
  - Remplacer les 17 `==` / `!=` par `===` / `!==`, et activer `eqeqeq` dans `.oxlintrc.json`.
  - Faire disparaître les 4 avertissements du lint.
  - Lire le port via `env.PORT` dans `main.ts`.
- **B-23 Rangement**
  - Déplacer `AUDIT_AUTHENTIFICATION.md` et `diagramme-classes-conception.svg` dans `docs/`.
  - Renommer `attesatation-pdf.service.ts` en `attestation-pdf.service.ts`.

---

## 7. Points forts à garder

- **Architecture en couches par fonctionnalité** : contrôleur → use case → repository → Prisma, avec DTO, mappers et types séparés.
- **Use cases d'une seule intention** (`agent.save.ts`, `agent.update.ts`) : faciles à lire et à tester.
- **Transaction passée aux repositories** (`tx?: DbClient`) : le use case décide de la frontière transactionnelle (*Unit of Work*).
- **Traduction des erreurs Prisma** par décorateur (`@HandlePrismaErrors`), et filtres d'exception globaux qui journalisent la pile sans l'envoyer au client.
- **Validation de la configuration au démarrage** (envalid), et `ValidationPipe` avec `whitelist: true`, qui retire les champs inconnus envoyés par le client.
- **BFF d'authentification solide** :
  - cookies `httpOnly` + `SameSite=Lax` ;
  - jeton CSRF comparé en temps constant ;
  - jetons Keycloak chiffrés au repos et vérifiés contre le JWKS ;
  - rafraîchissement protégé contre les appels concurrents.
- **CORS correctement restreint** : une seule origine (`FRONTEND_BASE_URL`), `credentials: true`, liste blanche de méthodes et d'en-têtes. C'est la bonne configuration pour une API à cookie.
- **Protection contre la traversée de répertoire** dans `FileStorageService`, et noms de fichiers générés par `randomUUID()`.
- **Journal d'audit par triggers PostgreSQL** et acteur propagé par `nestjs-cls`.
- **Outbox transactionnelle** pour les notifications, avec `FOR UPDATE SKIP LOCKED`.
- **Tests d'intégration sur PGlite** et **tests de garde** sur les décorateurs.
- **`no-floating-promises` activée** : une promesse non attendue est une erreur.

---

## 8. Revue par domaine : ce qui a été vérifié

| Domaine | Vérifié | Résultat |
|---|---|---|
| Authentification | Flux OIDC, cookies, CSRF, chiffrement, JWKS | Bon, sauf les secrets par défaut (B-01) |
| Autorisation | Guards, `@RequirePermissions` par route | **Insuffisant** (B-02, B-03) |
| CORS | `main.ts`, `main-notifications.ts` | Bon |
| En-têtes HTTP | helmet, CSP, HSTS | Absents (B-05) |
| Limitation de débit | throttler | Absente (B-06) |
| Validation des entrées | `ValidationPipe` whitelist, DTO class-validator, pipes `ParseIntPipe` | Bon |
| Injection SQL | Prisma paramétré ; SQL brut limité aux migrations et au relais | Pas de risque relevé |
| Injection HTML (PDF, notifications) | Handlebars échappe dans les PDF ; les notifications utilisent `noEscape`, mais React les affiche comme du texte | Acceptable ; ne jamais réutiliser ces gabarits dans un e-mail HTML sans échappement |
| Fichiers | Taille, type, signature PDF, traversée de répertoire | Bon, avec les réserves de B-17 |
| Secrets | `.env` ignoré par git, valeurs par défaut | **Défauts dangereux** (B-01) |
| Erreurs | Filtres globaux, pas de pile envoyée au client | Bon |
| Dépendances | `npm audit --omit=dev` | **13 vulnérabilités** (B-04) |
| Base de données | Index, contraintes, transactions, purges | Index et purge de sessions à compléter (B-13, B-14) |
| Performance | Pagination, requêtes, Chromium partagé | Pagination à généraliser (B-08) |
| Fiabilité | Arrêt propre, reconnexion RabbitMQ, outbox | Bon ; il manque les routes de santé (B-12) |
| Observabilité | Journaux, corrélation, métriques | À construire (B-15) |
| Tests | 14 fichiers, 119 tests verts | Couverture métier insuffisante (B-09) |
| Livraison | CI, Docker, Dependabot | À construire (B-11, B-12) |

---

## 9. Comment vérifier les corrections

| ID | Vérification |
|---|---|
| B-01 | `NODE_ENV=production node dist/main` **sans** `SESSION_ENCRYPTION_KEY` doit refuser de démarrer |
| B-02 | `curl -i http://localhost:3000/agents`, puis `curl -i http://localhost:3000/agents/1/card`, sans cookie : réponse attendue 401 |
| B-03 | Se connecter avec un compte sans rôle, puis `PATCH /agents/1` : réponse attendue 403 |
| B-04 | `npm audit --omit=dev --audit-level=high` doit se terminer avec le code 0 |
| B-05 | `curl -I` : présence de `Content-Security-Policy`, `X-Content-Type-Options` et `Strict-Transport-Security` |
| B-06 | 200 requêtes en une minute sur `/auth/login` : réponse 429 attendue |
| B-07 | `/docs` renvoie 404 en production |
| B-08 | `GET /agents?taille=1000` est borné à la taille maximale |

---

## 10. Outils pour gagner du temps

| Besoin | Outil | Gain |
|---|---|---|
| Garde-fous avant commit | **husky + lint-staged** (`oxlint`, `prettier`, `tsc`) | Plus de commit cassé ni de débat de formatage |
| Intégration continue | **GitHub Actions** : `npm ci`, `lint`, `build`, `test`, `npm audit` | Problèmes vus avant la fusion |
| Dépendances | **Dependabot** (`npm`), ou **Renovate** | Mises à jour et correctifs proposés automatiquement |
| Sécurité | `helmet`, `@nestjs/throttler`, **OWASP ZAP** (scan automatique de l'API), **Semgrep** (analyse statique) | Failles courantes détectées sans effort |
| Messages de commit | **commitlint** (la convention `feat(...)` est déjà suivie) | Changelog généré automatiquement |
| Génération de code | **Plop** ou un *schematic* Nest maison (controller, use cases, repository, DTO, mapper, spec) | Les modules de référentiel se ressemblent : environ une heure gagnée par module |
| Base de données | `npx prisma studio`, `EXPLAIN ANALYZE` | Explorer les données et comprendre une requête lente |
| API | Swagger en développement, **Bruno** ou REST Client avec des fichiers versionnés | Scénarios rejouables, y compris les tests d'accès (401/403) |
| Tests | Extension **Vitest** de VS Code, `test:watch`, `test:cov` | Relancer un test d'un clic, voir le code non couvert |
| Journaux | **nestjs-pino** + `pino-pretty` en développement | Journaux JSON en production, lisibles en développement |
| Débogage | `npm run start:debug` + configuration VS Code « Attach » | Points d'arrêt au lieu de `console.log` |

---

## 11. Erreurs à éviter dans les futurs projets

1. **Ouvrir par défaut** : un guard qui laisse passer ce qu'il ne connaît pas finit toujours par laisser passer une route sensible. Ferme tout, puis ouvre explicitement.
2. **Confondre l'interface et la sécurité** : masquer un bouton dans le frontend ne protège rien ; seul le serveur fait foi.
3. **Mettre des secrets en valeur par défaut** : un oubli de configuration ne doit jamais donner une application qui démarre « presque bien ». Elle doit refuser de démarrer.
4. **Renvoyer des listes complètes** : pagine dès la première route de liste.
5. **Oublier les en-têtes et la limitation de débit** : ce sont quelques lignes au début du projet, beaucoup plus de travail à la fin.
6. **Laisser vieillir les dépendances** : `npm audit` dans la CI dès le premier jour.
7. **Coder d'abord, tester ensuite** : un module écrit sans test n'en reçoit presque jamais.
8. **Faire un effet de bord hors transaction** (message, e-mail, fichier) sans outbox ni compensation.
9. **Dépendre d'internes privés** d'une bibliothèque sans test qui le détecte.
10. **Ignorer les avertissements** : ils finissent par masquer les vrais problèmes.
11. **Laisser grossir les tables techniques** (sessions, journaux, notifications) : prévois une purge pour chacune dès sa création.
12. **Garder des conventions implicites** (langue, emplacement des tests, nommage) : écris-les dans le README dès le premier jour.

---

## 12. Ce qu'il faut apprendre, et où le voir dans le projet

### 12.1 Parcours conseillé

| # | Sujet | À maîtriser | Où le voir ici |
|---|---|---|---|
| 1 | **TypeScript** | Types utilitaires (`Omit`, `Partial`, `Record`), génériques, unions discriminées, `satisfies`, `as const`, `type` et `interface` | `agent.types.ts`, `notification.registry.ts` (générique `crud<P>`), `storage.settings.ts` (`satisfies`) |
| 2 | **JavaScript asynchrone** | Promesses, `async`/`await`, `Promise.all`, gestion des erreurs, promesses non attendues | Tous les use cases |
| 3 | **NestJS : bases** | Modules, providers, injection de dépendances, contrôleurs, DTO avec `class-validator` | `agent.module.ts`, `agent.controller.ts` |
| 4 | **NestJS : cycle d'une requête** | Middleware → Guard → Interceptor → Pipe → Handler → Filter | `token-auth.middleware.ts`, `mutation-auth.guard.ts`, `image-upload.interceptor.ts`, `application-exception.filter.ts` |
| 5 | **Décorateurs et métadonnées** | `SetMetadata`, `Reflector`, décorateurs de classe et de méthode | `require-permissions.decorator.ts`, `handle-prisma-errors.decorator.ts`, `notifier.decorator.ts` |
| 6 | **Prisma** | Schéma, relations, migrations, `$transaction` interactive, extensions de client | `prisma/models/*`, `soft-delete.extension.ts` |
| 7 | **PostgreSQL** | Index et `EXPLAIN`, contraintes, triggers, verrous (`FOR UPDATE SKIP LOCKED`, verrous consultatifs), isolation | Migrations, `notification-relais.service.ts` |
| 8 | **Sécurité web** | OWASP Top 10 : contrôle d'accès (B-02, B-03), configuration (B-01), composants vulnérables (B-04) ; CORS, CSRF, en-têtes, cookies, limitation de débit | Ce document, `auth/*` |
| 9 | **OAuth 2 / OpenID Connect** | *Authorization code* + PKCE, JWT et JWKS, BFF | `docs/feat/authentification`, `keycloak-oidc.service.ts` |
| 10 | **Autorisation** | RBAC, *deny by default*, contrôle au niveau de l'objet | `securite/*` |
| 11 | **Messagerie** | RabbitMQ (échanges, files, fanout, confirmations), au moins une fois, idempotence | `infrastructure/messaging/*`, `notification-consumer.service.ts` |
| 12 | **Temps réel** | SSE, WebSocket, RxJS `Observable` | `flux-notifications.*` |
| 13 | **Tests** | Vitest, doubles de test, tests d'intégration, base en mémoire, pyramide des tests | `notification.integration.spec.ts` |
| 14 | **Exploitation** | Docker multi-étapes, routes de santé, journaux structurés, variables d'environnement, secrets | `.devcontainer/*`, B-12, B-15 |
| 15 | **Git** | Branches, commits conventionnels, `rebase`, revue de code | Historique du dépôt |

### 12.2 Design patterns présents dans le code

| Pattern | Où | À retenir |
|---|---|---|
| Repository | `*/repositories/*` | Isole l'accès aux données |
| Use Case / Command | `*/use-cases/*` | Une classe correspond à une intention |
| Unit of Work | `$transaction` + `tx` | Une seule frontière transactionnelle |
| DTO / Mapper | `*/dtos`, `*/mappers` | Le modèle de base ne sort jamais tel quel |
| Decorator | `@HandlePrismaErrors`, `@RequirePermissions`, `@Notifier` | Comportement transversal sans toucher au métier |
| Dependency Injection | NestJS | Code testable |
| Adapter / Strategy | `EventPublisher` → `RabbitmqPublisher` | Changer de courtier sans toucher au métier |
| Transactional Outbox | `notification-relais.service.ts` | Cohérence entre la base et les messages |
| Publish/Subscribe | Échange fanout | Consommateurs indépendants |
| Registry | `notification.registry.ts` | Configuration centralisée |
| Backend For Frontend | `modules/auth` | Aucun jeton dans le navigateur |

### 12.3 Ressources

- Documentation de NestJS : *Fundamentals*, *Security* (helmet, CORS, CSRF, rate limiting), *Techniques → Logger*.
- Documentation de Prisma : *Transactions*, *Client extensions*, *Indexes*.
- **OWASP Top 10**, **OWASP API Security Top 10**, **OWASP ASVS** (une liste de contrôle à appliquer sur ce projet).
- *Designing Data-Intensive Applications* (Martin Kleppmann).
- microservices.io : *Transactional outbox*, *Idempotent consumer*.
- *Clean Code* (Robert C. Martin) et *Refactoring* (Martin Fowler).

---

## 13. Plan d'action

| Ordre | ID | Action | Effort |
|---|---|---|---|
| 1 | B-01 | `devDefault` pour les secrets, `NODE_ENV` obligatoire, cookie `Secure` exigé en production | 2 h |
| 2 | B-04 | `npm audit fix` + vérification lint, build et tests | 1 h |
| 3 | B-02, B-03 | Guard *deny by default*, `@Public()`, permissions par route, test de garde | **fait** (`80f3170`) |
| 4 | B-05, B-06, B-07 | helmet, throttler, Swagger limité au développement | une demi-journée |
| 5 | B-10, B-11 | `.gitignore`, CI, husky, Dependabot npm | une demi-journée |
| 6 | B-08 | Pagination serveur sur toutes les listes | 1 à 2 jours |
| 7 | B-09 | Tests des use cases et tests d'accès 401/403 | 3 jours |
| 8 | B-12 | Routes de santé + Dockerfile de production | 1 jour |
| 9 | B-13 à B-20 | Dette P2 | 1 sprint |
| 10 | B-21 à B-23 | Style P3 | au fil de l'eau |

---

## 14. Suivi des corrections

Mis à jour le 19/12/2026, après la deuxième phase de la fonctionnalité « authentification » (`docs/feat/authentification/README.md`, § 5).

### B-02 Lectures métier accessibles sans connexion : corrigé

- **Commit** : `80f3170` feat(securite): lock every route by default and enforce business permissions.
- **Réalisation** :
  - `SessionAuthGuard` est un guard global (`APP_GUARD`) : toute route exige une session ;
  - le décorateur `@RoutePublique()` (l'équivalent du `@Public()` proposé) n'ouvre que les 4 routes OIDC : `/auth/connexion`, `/auth/connexion-url`, `/auth/callback`, `/auth/registration/complete` ;
  - les images des cartes professionnelles (`GET /agents/:matricule/card`) exigent `agents.lire`.
- **Preuve** : `src/modules/securite/authorization/routes-protegees.spec.ts` échoue si une autre route devient publique. `GET /agents` sans cookie renvoie 401.
- **Reste** : ajouter `/health` aux routes publiques quand la route de santé existera (B-12).

### B-03 Mutations métier sans contrôle de permission : corrigé pour les routes

- **Commit** : `80f3170`.
- **Réalisation** :
  - codes typés (`permission-codes.ts`, type `PermissionCode`) et catalogue par entité métier : `agents`, `familles_agents`, `beneficiaires`, `attestations` (+ `approuver`, `rejeter`), `prestataires`, `structures`, `lieux`, `categories`, `suppression` (`creer`, `lire`, `approuver`, `rejeter`) ;
  - `@RequiertPermissions` sur chaque route : `lire` sur la classe, `creer` sur POST, `modifier` sur PATCH. Les listes des référentiels restent ouvertes aux utilisateurs connectés ;
  - une demande de suppression exige `suppression.creer` et `<module>.supprimer` sur la ressource visée.
- **Preuve** : `routes-protegees.spec.ts` échoue si une route métier n'a pas de permission ; `permission-catalog.spec.ts`.
- **Reste** : le **contrôle au niveau de l'objet** (par exemple, une attestation ne doit pas être approuvée par son propre demandeur).

### B-06 Limitation de débit : partiel

- La page de connexion Keycloak est protégée contre la force brute : blocage après 5 échecs, attente croissante jusqu'à 15 min (`keycloak-setup.sh`).
- L'API n'a toujours pas de `@nestjs/throttler` : uploads, PDF et `/auth/*` restent à limiter.

### Autres apports de la même phase

- **Comptes Gmail uniquement**, vérifiés par le BFF et par le profil utilisateur Keycloak (`4571a99`).
- **Réglages du realm** : 60 min pour finir une connexion, liens de réinitialisation valables 15 min (`ef66f99`).
- **Retour de connexion** : le callback ouvre la page demandée avec `?connexion=reussie`, ajouté seulement après la création de la session (`506e403`, `redirection-frontend.ts`, 4 tests).
