import { PERMISSIONS, type PermissionCode } from './permission-codes.js';

/** Définition d'une permission du catalogue, synchronisée en base au démarrage. */
export interface PermissionDefinition {
  code: PermissionCode;
  nom: string;
  description: string;
  module: string;
  /**
   * Anciens codes dont ce code reprend les droits : à sa première création,
   * il est attribué aux rôles qui détiennent l'un d'eux. Ensuite, plus rien
   * n'est réattribué (un retrait manuel reste acquis).
   */
  heriteDe?: readonly string[];
}

type Crud = { lire: PermissionCode; creer: PermissionCode; modifier: PermissionCode; supprimer: PermissionCode };

/** Génère les définitions des quatre permissions CRUD d'un module, avec leur libellé. */
const crud = (
  codes: Crud,
  module: string,
  libelle: string,
  heriteDe: Partial<Record<keyof Crud, readonly string[]>> = {},
): readonly PermissionDefinition[] => [
  {
    code: codes.lire,
    nom: `Consulter ${libelle}`,
    description: `Consulter les données du module ${module}.`,
    module,
    heriteDe: heriteDe.lire,
  },
  {
    code: codes.creer,
    nom: `Créer ${libelle}`,
    description: `Créer des données dans le module ${module}.`,
    module,
    heriteDe: heriteDe.creer,
  },
  {
    code: codes.modifier,
    nom: `Modifier ${libelle}`,
    description: `Modifier les données du module ${module}.`,
    module,
    heriteDe: heriteDe.modifier,
  },
  {
    code: codes.supprimer,
    nom: `Supprimer ${libelle}`,
    description: `Demander la suppression des données du module ${module}.`,
    module,
    heriteDe: heriteDe.supprimer,
  },
];

/** Catalogue de toutes les permissions contrôlées par l'application. */
export const CATALOGUE_PERMISSIONS: readonly PermissionDefinition[] = [
  ...crud(PERMISSIONS.utilisateurs, 'utilisateurs', 'les utilisateurs'),
  {
    code: 'utilisateurs.inviter',
    nom: 'Inviter un utilisateur',
    description:
      'Créer un compte Keycloak et envoyer une invitation à un utilisateur.',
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

  ...crud(PERMISSIONS.roles, 'roles', 'les rôles'),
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

  ...crud(PERMISSIONS.groupes, 'groupes', 'les groupes'),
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

  // Entités métier
  ...crud(PERMISSIONS.agents, 'agents', 'les agents'),
  ...crud(PERMISSIONS.famillesAgents, 'familles_agents', 'les familles d’agents (conjoints et enfants)', {
    lire: ['agents.lire', 'personnes.lire'],
    creer: ['agents.creer', 'personnes.creer'],
    modifier: ['agents.modifier', 'personnes.modifier'],
    supprimer: ['agents.supprimer', 'personnes.supprimer'],
  }),
  ...crud(PERMISSIONS.beneficiaires, 'beneficiaires', 'les bénéficiaires'),
  ...crud(PERMISSIONS.attestations, 'attestations', 'les prises en charge (attestations)'),
  {
    code: PERMISSIONS.attestations.approuver,
    nom: 'Approuver une prise en charge',
    description: 'Approuver une attestation de prise en charge.',
    module: 'attestations',
    heriteDe: ['attestations.modifier'],
  },
  {
    code: PERMISSIONS.attestations.rejeter,
    nom: 'Rejeter une prise en charge',
    description: 'Rejeter une attestation de prise en charge.',
    module: 'attestations',
    heriteDe: ['attestations.modifier'],
  },
  {
    code: PERMISSIONS.attestations.simuler,
    nom: 'Simuler l’utilisation d’une prise en charge',
    description: 'Enregistrer la date d’utilisation simulée d’une attestation validée.',
    module: 'attestations',
  },
  ...crud(PERMISSIONS.prestataires, 'prestataires', 'les prestataires'),
  ...crud(PERMISSIONS.prestations, 'prestations', 'les prestations'),
  ...crud(PERMISSIONS.lieux, 'lieux', 'les lieux'),
  ...crud(PERMISSIONS.structures, 'structures', 'les structures organisationnelles'),
  ...crud(PERMISSIONS.categories, 'categories', 'les catégories'),

  {
    code: PERMISSIONS.journal.lire,
    nom: 'Consulter le journal des actions',
    description:
      'Consulter et exporter en PDF l’historique des actions effectuées sur les données métier.',
    module: 'journal',
  },
  {
    code: PERMISSIONS.statistiques.lire,
    nom: 'Consulter les statistiques',
    description:
      'Consulter les statistiques générales des attestations et des prestataires, sans donnée nominative.',
    module: 'statistiques',
  },
  {
    code: PERMISSIONS.statistiques.beneficiaires,
    nom: 'Consulter les statistiques par bénéficiaire',
    description:
      'Voir les prestations demandées par chaque bénéficiaire, et chez quels prestataires (données de santé).',
    module: 'statistiques',
  },

  {
    code: PERMISSIONS.assistant.utiliser,
    nom: 'Utiliser l’assistant',
    description:
      'Poser des questions à l’assistant et lui faire préparer des actions, dans la limite de ses autres permissions.',
    module: 'assistant',
  },

  // Workflow de suppression
  {
    code: PERMISSIONS.suppression.creer,
    nom: 'Demander une suppression',
    description:
      'Demander la suppression logique d’un élément et de ses éléments dépendants, et annuler ses propres demandes. La permission <module>.supprimer de l’élément est aussi exigée.',
    module: 'suppression',
    heriteDe: ['suppression.demander'],
  },
  {
    code: PERMISSIONS.suppression.lire,
    nom: 'Consulter les demandes de suppression',
    description: 'Lister et consulter toutes les demandes de suppression.',
    module: 'suppression',
    heriteDe: ['suppression.demander', 'suppression.approuver'],
  },
  {
    code: PERMISSIONS.suppression.approuver,
    nom: 'Approuver une suppression',
    description: 'Approuver les demandes de suppression des autres utilisateurs.',
    module: 'suppression',
  },
  {
    code: PERMISSIONS.suppression.rejeter,
    nom: 'Rejeter une suppression',
    description: 'Rejeter les demandes de suppression des autres utilisateurs.',
    module: 'suppression',
    heriteDe: ['suppression.approuver'],
  },
  {
    code: 'notifications.personnel',
    nom: 'Notifications : personnel',
    description:
      'Être notifié des ajouts et modifications d’agents et de familles d’agents.',
    module: 'notification',
  },
  {
    code: 'notifications.prise_en_charge',
    nom: 'Notifications : prise en charge',
    description:
      'Être notifié des bénéficiaires et des demandes et modifications d’attestations.',
    module: 'notification',
  },
  {
    code: 'notifications.prestataires',
    nom: 'Notifications : prestataires',
    description:
      'Être notifié des ajouts et modifications de prestataires.',
    module: 'notification',
  },
  {
    code: 'notifications.referentiels',
    nom: 'Notifications : référentiels',
    description:
      'Être notifié des changements de catégories, structures et lieux.',
    module: 'notification',
  },
  {
    code: 'notifications.securite',
    nom: 'Notifications : sécurité',
    description:
      'Être notifié des changements d’utilisateurs, de rôles et de groupes.',
    module: 'notification',
  },
] as const;

/** Rôle système administrateur, qui reçoit toutes les permissions du catalogue. */
export const ROLE_ADMIN = {
  code: 'ADMIN',
  nom: 'Administrateur',
  description:
    'Rôle système disposant de toutes les permissions du catalogue contrôlé.',
  estSysteme: true,
} as const;
