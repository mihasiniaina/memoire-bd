/**
 * Codes de permission : source unique, utilisée par le catalogue, les
 * contrôleurs (`@RequiertPermissions`) et le contrat OpenAPI de `/auth/me`
 * (le frontend en génère son type `PermissionCode`).
 *
 * Convention : `<module>.<action>`. Chaque entité métier est un module avec
 * les quatre actions CRUD ; les tables techniques (ex. `personnes`) n'en ont
 * pas, leurs droits viennent de l'entité qui les porte.
 */
const crud = <M extends string>(module: M) =>
  ({
    lire: `${module}.lire`,
    creer: `${module}.creer`,
    modifier: `${module}.modifier`,
    supprimer: `${module}.supprimer`,
  }) as const;

/** Codes de permission regroupés par module. */
export const PERMISSIONS = {
  // Entités métier
  agents: crud('agents'),
  famillesAgents: crud('familles_agents'),
  beneficiaires: crud('beneficiaires'),
  attestations: {
    ...crud('attestations'),
    approuver: 'attestations.approuver',
    rejeter: 'attestations.rejeter',
    simuler: 'attestations.simuler',
  },
  prestataires: crud('prestataires'),
  prestations: crud('prestations'),
  structures: crud('structures'),
  lieux: crud('lieux'),
  categories: crud('categories'),

  // Workflow de suppression
  suppression: {
    creer: 'suppression.creer',
    lire: 'suppression.lire',
    approuver: 'suppression.approuver',
    rejeter: 'suppression.rejeter',
  },

  // Administration
  utilisateurs: {
    ...crud('utilisateurs'),
    inviter: 'utilisateurs.inviter',
    gererRoles: 'utilisateurs.roles.gerer',
    gererGroupes: 'utilisateurs.groupes.gerer',
  },
  roles: { ...crud('roles'), gererPermissions: 'roles.permissions.gerer' },
  permissions: { lire: 'permissions.lire' },
  groupes: {
    ...crud('groupes'),
    gererMembres: 'groupes.membres.gerer',
    gererRoles: 'groupes.roles.gerer',
  },
  invitations: { lire: 'invitations.lire' },
  journal: { lire: 'journal.lire' },
  statistiques: { lire: 'statistiques.lire', beneficiaires: 'statistiques.beneficiaires' },
  assistant: { utiliser: 'assistant.utiliser' },

  // Abonnements aux notifications
  notifications: {
    personnel: 'notifications.personnel',
    priseEnCharge: 'notifications.prise_en_charge',
    prestataires: 'notifications.prestataires',
    referentiels: 'notifications.referentiels',
    securite: 'notifications.securite',
  },
} as const;

type Feuilles<T> = T extends string ? T : { [K in keyof T]: Feuilles<T[K]> }[keyof T];

/** Tout code de permission connu de l'application. */
export type PermissionCode = Feuilles<typeof PERMISSIONS>;

const feuilles = (valeur: unknown): string[] =>
  typeof valeur === 'string'
    ? [valeur]
    : Object.values(valeur as Record<string, unknown>).flatMap(feuilles);

/** Liste de tous les codes, pour le contrat OpenAPI et les tests. */
export const CODES_PERMISSIONS = [
  ...new Set(feuilles(PERMISSIONS)),
] as PermissionCode[];

const CODES = new Set<string>(CODES_PERMISSIONS);

/** Vrai si `code` fait partie du catalogue courant. */
export const estPermissionCode = (code: string): code is PermissionCode =>
  CODES.has(code);
