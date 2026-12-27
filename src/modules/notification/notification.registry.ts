import Handlebars from 'handlebars';
import {
  ActionNotification,
  CategorieNotification,
  NiveauNotification,
} from '../../generated/prisma/client.js';

/** Destinataires : détenteurs d'une permission, ou utilisateurs nommés par le service. */
export type CibleNotification =
  | { categorie: typeof CategorieNotification.PERMISSION; permission: string }
  | { categorie: typeof CategorieNotification.CIBLEE };

/** Définition d'un type de notification dans le registre. */
export interface DefinitionNotification {
  action: ActionNotification;
  /** Importance affichée par le frontend (couleur, étiquette). */
  niveau: NiveauNotification;
  /** Modèle Prisma dont l'écriture capturée fournit `ressourceId` et le libellé. */
  modele: string;
  /** Clé de route côté frontend. */
  ressourceType: string;
  cible: CibleNotification;
  /** Faux quand la ressource n'existe plus après l'action. */
  cliquable: boolean;
  /** Gabarits Handlebars ; variables : `acteur`, `libelle`, puis le payload. */
  titre: string;
  message: string;
}

/** Permissions d'abonnement aux notifications, données à ADMIN par migration. */
export const PERMISSIONS_NOTIFICATION = {
  personnel: 'notifications.personnel',
  priseEnCharge: 'notifications.prise_en_charge',
  prestataires: 'notifications.prestataires',
  referentiels: 'notifications.referentiels',
  securite: 'notifications.securite',
} as const;

/** Cible les utilisateurs qui détiennent la permission d'abonnement. */
const parPermission = (permission: string): CibleNotification => ({
  categorie: CategorieNotification.PERMISSION,
  permission,
});
const ciblee: CibleNotification = { categorie: CategorieNotification.CIBLEE };

/** Création et modification d'une ressource, notifiées aux abonnés du sujet. */
function crud<P extends string>(
  prefixe: P,
  modele: string,
  ressourceType: string,
  /** Nom avec article indéfini (« un agent ») et défini (« l’agent »). */
  nom: { un: string; le: string },
  permission: string,
): Record<`${P}_CREE` | `${P}_MODIFIE`, DefinitionNotification> {
  const cible = parPermission(permission);
  return {
    [`${prefixe}_CREE` as const]: {
      action: ActionNotification.CREATION,
      niveau: NiveauNotification.INFORMATION,
      modele,
      ressourceType,
      cible,
      cliquable: true,
      titre: `Ajout d’${nom.un}`,
      message: `{{acteur}} a ajouté ${nom.un} « {{libelle}} ».`,
    },
    [`${prefixe}_MODIFIE` as const]: {
      action: ActionNotification.MODIFICATION,
      niveau: NiveauNotification.INFORMATION,
      modele,
      ressourceType,
      cible,
      cliquable: true,
      titre: `Modification d’${nom.un}`,
      message: `{{acteur}} a modifié ${nom.le} « {{libelle}} ».`,
    },
  } as Record<`${P}_CREE` | `${P}_MODIFIE`, DefinitionNotification>;
}

const P = PERMISSIONS_NOTIFICATION;

export const REGISTRE_NOTIFICATIONS = {
  ...crud('AGENT', 'Agent', 'agent', { un: 'un agent', le: 'l’agent' }, P.personnel),
  ...crud('FAMILLE_AGENT', 'FamilleAgent', 'famille-agent', { un: 'une famille d’agent', le: 'la famille d’agent' }, P.personnel),
  ...crud('CATEGORIE_AGENT', 'CategorieAgent', 'categorie-agent', { un: 'une catégorie d’agent', le: 'la catégorie d’agent' }, P.referentiels),
  ...crud('STRUCTURE', 'StructureOrganisationnelle', 'structure-organisationnelle', { un: 'une structure organisationnelle', le: 'la structure organisationnelle' }, P.referentiels),
  ...crud('BENEFICIAIRE', 'Beneficiaire', 'beneficiaire', { un: 'un bénéficiaire', le: 'le bénéficiaire' }, P.priseEnCharge),
  ...crud('PRESTATAIRE', 'Prestataire', 'prestataire', { un: 'un prestataire', le: 'le prestataire' }, P.prestataires),
  ...crud('CATEGORIE_PRESTATAIRE', 'CategoriePrestataire', 'categorie-prestataire', { un: 'une catégorie de prestataire', le: 'la catégorie de prestataire' }, P.referentiels),
  ...crud('PRESTATION', 'Prestation', 'prestation', { un: 'une prestation', le: 'la prestation' }, P.referentiels),
  ...crud('LIEU', 'Lieu', 'lieu', { un: 'un lieu', le: 'le lieu' }, P.referentiels),
  ...crud('ROLE', 'Role', 'role', { un: 'un rôle', le: 'le rôle' }, P.securite),
  ...crud('GROUPE', 'Groupe', 'groupe', { un: 'un groupe', le: 'le groupe' }, P.securite),
  ...crud('UTILISATEUR', 'Utilisateur', 'utilisateur', { un: 'un utilisateur', le: 'l’utilisateur' }, P.securite),

  ROLE_SUPPRIME: {
    action: ActionNotification.SUPPRESSION,
    niveau: NiveauNotification.CRITIQUE,
    modele: 'Role',
    ressourceType: 'role',
    cible: parPermission(P.securite),
    cliquable: false,
    titre: 'Suppression d’un rôle',
    message: '{{acteur}} a supprimé le rôle « {{libelle}} ».',
  },
  GROUPE_SUPPRIME: {
    action: ActionNotification.SUPPRESSION,
    niveau: NiveauNotification.CRITIQUE,
    modele: 'Groupe',
    ressourceType: 'groupe',
    cible: parPermission(P.securite),
    cliquable: false,
    titre: 'Suppression d’un groupe',
    message: '{{acteur}} a supprimé le groupe « {{libelle}} ».',
  },
  SUPER_ADMIN_NOMME: {
    action: ActionNotification.MODIFICATION,
    niveau: NiveauNotification.CRITIQUE,
    modele: 'Utilisateur',
    ressourceType: 'utilisateur',
    // La personne concernée et les autres super admins.
    cible: ciblee,
    cliquable: true,
    titre: 'Nouveau super admin',
    message: '{{acteur}} a nommé « {{libelle}} » super admin.',
  },
  SUPER_ADMIN_RETIRE: {
    action: ActionNotification.MODIFICATION,
    niveau: NiveauNotification.CRITIQUE,
    modele: 'Utilisateur',
    ressourceType: 'utilisateur',
    // La personne concernée et les autres super admins.
    cible: ciblee,
    cliquable: true,
    titre: 'Titre de super admin retiré',
    message: '{{acteur}} a retiré le titre de super admin à « {{libelle}} ».',
  },
  SUPER_ADMIN_TRANSMIS: {
    action: ActionNotification.MODIFICATION,
    niveau: NiveauNotification.CRITIQUE,
    modele: 'Utilisateur',
    ressourceType: 'utilisateur',
    // La personne concernée et les autres super admins.
    cible: ciblee,
    cliquable: true,
    titre: 'Nouveau super admin principal',
    message: '{{acteur}} a transmis le titre de super admin principal à « {{libelle}} ».',
  },
  INVITATION_RENVOYEE: {
    action: ActionNotification.MODIFICATION,
    niveau: NiveauNotification.INFORMATION,
    modele: 'Invitation',
    ressourceType: 'invitation',
    cible: parPermission(P.securite),
    cliquable: true,
    titre: 'Invitation renvoyée',
    message: '{{acteur}} a renvoyé l’invitation de « {{libelle}} ».',
  },
  INVITATION_ANNULEE: {
    action: ActionNotification.MODIFICATION,
    niveau: NiveauNotification.INFORMATION,
    modele: 'Invitation',
    ressourceType: 'invitation',
    cible: parPermission(P.securite),
    cliquable: true,
    titre: 'Invitation annulée',
    message: '{{acteur}} a annulé l’invitation de « {{libelle}} ».',
  },

  ATTESTATION_DEMANDEE: {
    action: ActionNotification.DEMANDE_ATTESTATION,
    niveau: NiveauNotification.ACTION_REQUISE,
    modele: 'Attestation',
    ressourceType: 'attestation',
    cible: parPermission(P.priseEnCharge),
    cliquable: true,
    titre: 'Demande d’attestation',
    message: '{{acteur}} a demandé une attestation de prise en charge « {{libelle}} ».',
  },
  ATTESTATION_MODIFIEE: {
    action: ActionNotification.MODIFICATION,
    niveau: NiveauNotification.INFORMATION,
    modele: 'Attestation',
    ressourceType: 'attestation',
    cible: parPermission(P.priseEnCharge),
    cliquable: true,
    titre: 'Modification d’une attestation',
    message: '{{acteur}} a modifié l’attestation « {{libelle}} ».',
  },
  ATTESTATION_VALIDEE: {
    action: ActionNotification.DECISION_ATTESTATION,
    niveau: NiveauNotification.REPONSE,
    modele: 'Attestation',
    ressourceType: 'attestation',
    cible: ciblee,
    cliquable: true,
    titre: 'Attestation validée',
    message: '{{acteur}} a validé votre attestation « {{libelle}} ».',
  },
  ATTESTATION_REFUSEE: {
    action: ActionNotification.DECISION_ATTESTATION,
    niveau: NiveauNotification.REPONSE,
    modele: 'Attestation',
    ressourceType: 'attestation',
    cible: ciblee,
    cliquable: true,
    titre: 'Attestation refusée',
    message: '{{acteur}} a refusé votre attestation « {{libelle}} »{{#if motif}} : {{motif}}{{/if}}.',
  },

  SUPPRESSION_DEMANDEE: {
    action: ActionNotification.DEMANDE_SUPPRESSION,
    niveau: NiveauNotification.CRITIQUE,
    modele: 'DemandeSuppression',
    ressourceType: 'demande-suppression',
    cible: parPermission('suppression.approuver'),
    cliquable: true,
    titre: 'Demande de suppression à examiner',
    message: '{{acteur}} demande la suppression de « {{libelle}} ».',
  },
  SUPPRESSION_APPROUVEE: {
    action: ActionNotification.SUPPRESSION_APPROUVEE,
    niveau: NiveauNotification.REPONSE,
    modele: 'DemandeSuppression',
    ressourceType: 'demande-suppression',
    cible: ciblee,
    // La donnée n'existe plus : rien à ouvrir.
    cliquable: false,
    titre: 'Suppression approuvée',
    message: '{{acteur}} a approuvé la suppression de « {{libelle}} ».',
  },
  SUPPRESSION_REJETEE: {
    action: ActionNotification.SUPPRESSION_REJETEE,
    niveau: NiveauNotification.REPONSE,
    modele: 'DemandeSuppression',
    ressourceType: 'demande-suppression',
    cible: ciblee,
    cliquable: true,
    titre: 'Suppression rejetée',
    message: '{{acteur}} a rejeté la suppression de « {{libelle}} »{{#if commentaire}} : {{commentaire}}{{/if}}.',
  },
  SUPPRESSION_ANNULEE: {
    action: ActionNotification.SUPPRESSION_ANNULEE,
    niveau: NiveauNotification.REPONSE,
    modele: 'DemandeSuppression',
    ressourceType: 'demande-suppression',
    cible: parPermission('suppression.approuver'),
    cliquable: false,
    titre: 'Demande de suppression annulée',
    message: '{{acteur}} a annulé sa demande de suppression de « {{libelle}} ».',
  },
} satisfies Record<string, DefinitionNotification>;

export type TypeNotification = keyof typeof REGISTRE_NOTIFICATIONS;

/** Renvoie la définition d'un type de notification, ou `undefined` s'il est inconnu. */
export function definitionDe(type: string): DefinitionNotification | undefined {
  return (REGISTRE_NOTIFICATIONS as Record<string, DefinitionNotification>)[type];
}

const gabarits = new Map<string, HandlebarsTemplateDelegate>();

/** Rend un gabarit en texte brut : l'affichage React échappe déjà. */
export function rendre(gabarit: string, contexte: Record<string, unknown>): string {
  let compile = gabarits.get(gabarit);
  if (compile === undefined) {
    compile = Handlebars.compile(gabarit, { noEscape: true, strict: false });
    gabarits.set(gabarit, compile);
  }
  return compile(contexte);
}
