import { RoleUtilisateur } from '../../../generated/prisma/enums.js';

export interface PermissionDefinition {
  code: string;
  nom: string;
  description: string;
  module: string;
}

const crud = (
  module: string,
  libelle: string,
): readonly PermissionDefinition[] => [
  {
    code: `${module}.lire`,
    nom: `Consulter ${libelle}`,
    description: `Consulter les données du module ${module}.`,
    module,
  },
  {
    code: `${module}.creer`,
    nom: `Créer ${libelle}`,
    description: `Créer des données dans le module ${module}.`,
    module,
  },
  {
    code: `${module}.modifier`,
    nom: `Modifier ${libelle}`,
    description: `Modifier les données du module ${module}.`,
    module,
  },
  {
    code: `${module}.supprimer`,
    nom: `Supprimer ${libelle}`,
    description: `Supprimer ou désactiver les données du module ${module}.`,
    module,
  },
];

/**
 * Catalogue contrôlé, versionné avec le code. Il ne contient volontairement
 * aucune permission pour les schémas `acte` et `facturation`, qui conservent
 * leur contrôle d'accès historique.
 */
export const CATALOGUE_PERMISSIONS: readonly PermissionDefinition[] = [
  ...crud('utilisateurs', 'les utilisateurs'),
  {
    code: 'utilisateurs.inviter',
    nom: 'Inviter un utilisateur',
    description:
      "Créer un compte Keycloak et envoyer une invitation à un utilisateur.",
    module: 'utilisateurs',
  },
  {
    code: 'utilisateurs.roles.gerer',
    nom: 'Gérer les rôles des utilisateurs',
    description: 'Attribuer ou retirer les rôles directs d’un utilisateur.',
    module: 'utilisateurs',
  },
  {
    code: 'utilisateurs.groupes.gerer',
    nom: 'Gérer les groupes des utilisateurs',
    description: 'Ajouter ou retirer un utilisateur de ses groupes.',
    module: 'utilisateurs',
  },

  ...crud('roles', 'les rôles'),
  {
    code: 'roles.permissions.gerer',
    nom: 'Gérer les permissions des rôles',
    description: 'Attribuer ou retirer les permissions d’un rôle.',
    module: 'roles',
  },
  {
    code: 'permissions.lire',
    nom: 'Consulter le catalogue de permissions',
    description: 'Lister les permissions disponibles dans l’application.',
    module: 'permissions',
  },

  ...crud('groupes', 'les groupes'),
  {
    code: 'groupes.membres.gerer',
    nom: 'Gérer les membres des groupes',
    description: 'Ajouter ou retirer les membres d’un groupe.',
    module: 'groupes',
  },
  {
    code: 'groupes.roles.gerer',
    nom: 'Gérer les rôles des groupes',
    description: 'Attribuer ou retirer les rôles portés par un groupe.',
    module: 'groupes',
  },

  {
    code: 'invitations.lire',
    nom: 'Consulter les invitations',
    description: 'Lister les invitations et leur statut.',
    module: 'invitations',
  },

  ...crud('agents', 'les agents'),
  ...crud('personnes', 'les personnes'),
  ...crud('attestations', 'les attestations'),
  ...crud('beneficiaires', 'les bénéficiaires'),
  ...crud('prestataires', 'les prestataires'),
  ...crud('lieux', 'les lieux'),
  ...crud('structures', 'les structures organisationnelles'),
  ...crud('categories', 'les catégories'),
] as const;

export const ROLE_ADMIN = {
  code: 'ADMIN',
  nom: 'Administrateur',
  description:
    'Rôle système disposant de toutes les permissions du catalogue contrôlé.',
  roleFacturation: RoleUtilisateur.CHEF,
  estSysteme: true,
} as const;
