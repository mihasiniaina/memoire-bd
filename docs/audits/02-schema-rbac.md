# Audit — Schéma RBAC et refonte du modèle `Utilisateur`

**Commit associé :** `feat(securite): ajouter le schéma RBAC et la refonte utilisateur`
**Date :** 5 décembre 2026
**Périmètre :** schéma Prisma `securite`, modèle `Utilisateur`, migration `20261202120000_authentification_securite`
**Statut :** prêt à être commité

---

## 1. Objectif

Préparer le stockage des rôles, permissions, groupes, invitations et sessions côté backend, tout en retirant de PostgreSQL les données d'authentification qui appartiennent désormais à Keycloak.

Le modèle `Utilisateur` devient un **compte local lié à une identité Keycloak** : il ne contient plus de nom d'utilisateur ni de mot de passe, mais un identifiant Keycloak, un état actif et des relations vers le RBAC et les sessions.

---

## 2. Tâches réalisées

- Ajout du schéma `securite` à la liste `datasource.schemas` de `prisma/schema.prisma`.
- Création de `prisma/models/securite/rbac.prisma` avec :
  - l'enum `TypeGroupe` (`POSTE`, `SERVICE`, `DIRECTION`, `AGENCE`, `AUTRE`) ;
  - l'enum `StatutInvitation` (`EN_ATTENTE`, `ENVOYEE`, `ACCEPTEE`, `EXPIREE`, `ANNULEE`, `ECHEC`) ;
  - les modèles `Role`, `Permission`, `UtilisateurRole`, `RolePermission` ;
  - les modèles `Groupe`, `GroupeRole`, `GroupeMembre` ;
  - les modèles `Invitation` et `Session`.
- Refonte de `prisma/models/user/utilisateur.prisma` :
  - ajout de `keycloakId` (UUID unique, nullable) ;
  - ajout de `actif` (booléen, `true` par défaut) ;
  - ajout de `createdAt` et `updatedAt` ;
  - ajout des relations `roles`, `groupes`, `sessions`, `invitationsRecues`, `invitationsCreees` ;
  - suppression de `username` et `mdp` ;
  - conservation de `role` (`RoleUtilisateur`) avec `OPERATEUR` par défaut, pour le module facturation historique.
- Création de la migration `20261202120000_authentification_securite` :
  - création du schéma `securite` et des enums ;
  - création des tables RBAC, invitations et sessions ;
  - suppression des colonnes `mot_de_passe` et `username` de `utilisateur.utilisateur` ;
  - ajout de `keycloak_id`, `actif`, `created_at`, `updated_at` ;
  - ajout des index et contraintes de clés étrangères.
- Application de la migration à la base de développement.

---

## 3. Méthode et choix techniques

- **Multi-schéma Prisma** : le RBAC est isolé dans `securite`, sans mélanger les tables métier existantes.
- **Aucun rôle par table Prisma** : le catalogue de permissions est une donnée applicative, pas une duplication de la structure des tables.
- **`keycloakId` nullable** : permet de pré-provisionner un compte local avant la première connexion Keycloak, puis de le lier lors du premier login. La contrainte d'unicité empêche deux comptes de pointer vers la même identité.
- **`role` legacy conservé** : le module facturation s'appuie encore sur `Utilisateur.role`. Ce champ est dérivé des rôles RBAC lors des affectations, afin de ne pas casser l'existant.
- **Suppression des secrets** : `username` et `mdp` sont supprimés ; Keycloak devient la seule source des identifiants et des mots de passe.
- **Migration générée puis appliquée** : `prisma migrate dev` n'étant pas utilisable en mode non interactif dans l'environnement, le diff a été produit puis appliqué avec `migrate deploy`.

---

## 4. Fichiers concernés

| Fichier | Nature |
|---|---|
| `prisma/schema.prisma` | Ajout du schéma `securite`. |
| `prisma/models/securite/rbac.prisma` | Nouveaux modèles RBAC, invitations et sessions. |
| `prisma/models/user/utilisateur.prisma` | Refonte du compte local. |
| `prisma/migrations/20261202120000_authentification_securite/migration.sql` | Migration du schéma et refonte de `utilisateur`. |
| `.devcontainer/docker-compose.yml` | Exposition locale de PostgreSQL sur `127.0.0.1:5432` pour les tests. |

---

## 5. Vérifications

- `node ./node_modules/prisma/build/index.js validate` : **schéma valide**.
- Migration appliquée à la base de développement.
- Le client Prisma généré expose bien les nouveaux modèles.
- `npm run build` et `npm run lint` ont été exécutés après l'intégration complète : succès (warnings préexistants hors périmètre).
- Aucun mot de passe ni nom d'utilisateur dans les modèles Prisma.

---

## 6. Améliorations possibles

1. **Backfill des comptes existants** : en production, prévoir une migration de données pour associer les anciens utilisateurs à leur identité Keycloak.
2. **Rendre `keycloakId` non nul** après la période de transition, une fois tous les comptes liés.
3. **Ajouter un index dédié au nettoyage des sessions** si le volume augmente (les index actuels couvrent l'utilisateur et l'inactivité).
4. **Documenter la propriété des schémas** : préciser dans le README que `securite` est réservé au RBAC et aux sessions.
5. **Prévoir une stratégie de migration réversible** pour les colonnes supprimées (`username`, `mdp`), même si les données de développement sont vides.
6. **Ajouter des tests de schéma** vérifiant les contraintes d'unicité et les cascades.

---

## 7. Conclusion

Le schéma est prêt à porter le RBAC, les invitations et les sessions, tout en laissant la gestion des identifiants à Keycloak. La conservation temporaire du champ `role` assure la compatibilité avec le module facturation jusqu'à sa migration.
