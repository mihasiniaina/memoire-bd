# Audit — suppression des modules métier inutilisés

## Périmètre

Suppression des fonctionnalités `acte`, `categorie-acte`, `plafond`,
`facturation` et `regles-prise-en-charge`, des entités Prisma associées et de
leurs références dans la composition NestJS.

Cet audit actualise les rapports historiques précédents sur le maintien du
module de facturation et des rôles legacy.

## Modifications

- Retrait des modules, contrôleurs, DTOs, services, repositories et cas d’usage
  des cinq fonctionnalités; retrait des modules correspondants de `AppModule`.
- Suppression des schémas Prisma PostgreSQL `acte` et `facturation`, de la table
  `pec.regle` et des enums devenus inutiles.
- Suppression de l’API `/actes` et du modèle Prisma Acte.
- Suppression des relations facture/suivi depuis les modèles Bénéficiaire,
  Prestataire et Utilisateur.
- Suppression du rôle historique de facturation dans le compte utilisateur et
  dans le modèle de rôle RBAC. L’API utilisateur et `/auth/me` renvoient les
  rôles RBAC et groupes; le filtre `GET /utilisateurs?role=` filtre maintenant
  par codes de rôles RBAC.
- Suppression des seeds, configurations TypeScript, tests dédiés et guides de
  facturation/suivi. Les catégories de stockage « factures » et les helpers de
  stockage associés ont également été retirés.
- Le seul jeu de tests E2E existant couvrait le workflow de facturation; sa
  suppression rendait la commande E2E sans tests (et en échec), donc sa
  configuration et son script ont également été retirés.
- Ajout d’une migration de suppression; les migrations antérieures restent
  intactes pour préserver l’historique.
- Le diagramme de classes antérieur est conservé comme document historique et
  signalé comme non représentatif du schéma courant.

## Conséquences fonctionnelles et données

- Les routes `/actes`, `/categories-actes`, `/plafonds`, `/factures`, `/suivis`
  et `/paies` ne sont plus enregistrées dans l’application.
- La migration supprime entièrement les schémas PostgreSQL `acte` et
  `facturation`, leurs données, les règles de prise en charge et les champs de
  rôle legacy. Cette opération est irréversible sans sauvegarde; sauvegarder la
  base et vérifier les consommateurs externes avant `prisma migrate deploy`.
- Les champs de rôle legacy (`utilisateur.role`, `roles.role_facturation`) sont
  supprimés. Les attributions RBAC par rôles/groupes restent disponibles, mais
  les clients qui lisent ou écrivent le rôle historique doivent migrer vers
  `roles` et `groupes`.
- Les fichiers déjà écrits dans les répertoires de stockage `factures` ne sont
  pas supprimés par la migration. Ils peuvent être archivés ou purgés après
  sauvegarde et vérification des obligations de conservation.

## Validation réalisée

- `prisma validate`, `prisma generate`, `npm run build` et le type-check de
  `tsconfig.seed-securite.json` réussissent.
- `npm test` réussit : 9 tests dans les 2 fichiers de test restants.
- `npm run lint` réussit avec des avertissements préexistants dans des modules
  non concernés par cette suppression.
- Aucun test E2E n’est conservé. La migration destructive n’a pas été appliquée
  à une base; valider son application sur une préproduction sauvegardée avant
  déploiement.
