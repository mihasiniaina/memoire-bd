# CEM Backend

## Description

Backend NestJS/Prisma pour gérer les agents, prestataires, bénéficiaires,
attestations, utilisateurs et structures organisationnelles de la CEM.

### Stack

- NestJS
- Prisma
- PostgreSQL

### Structure et conventions

- La logique métier est regroupée par fonctionnalité dans `src/modules/<module>`.
- Les repositories, cas d’usage, DTOs et types sont rangés dans leurs dossiers
  dédiés.
- Les contrôleurs documentent les réponses avec Swagger; `/docs` expose Swagger
  UI et `/docs-json` le document OpenAPI.
- L’authentification utilise le BFF Keycloak et l’autorisation repose sur les
  rôles, groupes et permissions RBAC.

### Routes principales

| Ressource                  | Préfixe                       |
| -------------------------- | ----------------------------- |
| Agents                     | `/agents`                     |
| Catégories d’agents        | `/agent-categories`           |
| Familles d’agents          | `/agent-families`             |
| Attestations               | `/attestations`               |
| Bénéficiaires              | `/beneficiaries`              |
| Prestataires               | `/providers`                  |
| Catégories de prestataires | `/provider-categories`        |
| Lieux                      | `/locations`                  |
| Structures organisation.   | `/organizational-structures`  |
| Utilisateurs               | `/utilisateurs`               |

Les actes, catégories d’actes, plafonds, factures et règles de prise en charge
ne sont plus exposés.

### Base de données

Après configuration de `.env`, appliquer les migrations puis générer le client :

```sh
npx prisma migrate deploy
npx prisma generate
npm run build
```

La migration de suppression des fonctionnalités retirera leurs tables et leurs
données associées. Consulter [l’audit de suppression](docs/audits/08-suppression-modules.md)
avant son déploiement.
