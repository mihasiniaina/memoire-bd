import type { UtilisateurAuthentifie } from '../../auth/auth.types.js';
import type { PermissionCode } from '../../securite/permissions/permission-codes.js';
import type { Champ, Valeurs } from './complement.js';
import type { DocumentAffiche } from './document.js';
import type { TypeFichier } from './fichier.js';

/** Paramètres d'un outil au format JSON Schema, sous-ensemble accepté en mode strict. */
export interface SchemaOutil {
  type: 'object';
  properties: Record<string, unknown>;
  required: string[];
  additionalProperties: false;
}

/** Ce que le serveur sait de l'appelant. Le modèle ne le choisit jamais. */
export interface ContexteOutil {
  utilisateur: UtilisateurAuthentifie;
  /** Vrai pour un élément interactif : la liste n'est pas coupée. */
  complet?: boolean;
  /** Fichier joint à la confirmation, déjà contrôlé. Il ne passe jamais par le modèle. */
  fichier?: FichierRecu;
}

export interface FichierRecu {
  buffer: Buffer;
  /** Type lu dans le contenu, pour une image. */
  mimetype?: string;
}

/** Image déjà enregistrée, montrée sur la carte : l'écran la lit avec les routes de l'application. */
export interface CarteActuelle {
  type: 'agent' | 'famille';
  /** Matricule de l'agent, ou identifiant du membre de la famille. */
  id: number;
}

/** Une ligne de la carte de confirmation ; `avant` est absent pour une création. */
export interface LigneProposition {
  champ: string;
  avant?: string | null;
  apres: string | null;
}

/** Résumé d'une action, calculé par le serveur à partir de la base. */
export interface Proposition {
  titre: string;
  lignes: LigneProposition[];
  /** Version de la fiche lue, revérifiée à l'exécution (412 si elle a changé). */
  version?: string;
  /** Ce que la version ne couvre pas, comme le fichier à remplacer : s'il a changé, rien n'est fait. Jamais montré. */
  etat?: string;
  carteActuelle?: CarteActuelle;
}

interface OutilBase<T extends object> {
  nom: string;
  /** Nom affiché à l'utilisateur. */
  titre: string;
  description: string;
  /** Moyens de donner les paramètres à l'écran, dans l'ordre. */
  champs: readonly Champ[];
  /** Classe class-validator qui valide les arguments produits par le modèle. */
  dto: new () => T;
  /** Toutes ces permissions sont exigées. */
  permissions: readonly PermissionCode[];
  /** Droits qui dépendent des arguments, exigés en plus une fois ceux-ci validés. */
  droitsSelon?(arguments_: T): readonly PermissionCode[];
}

/** Lecture : exécutée tout de suite, son résultat est rendu au modèle. */
export interface OutilConsultation<T extends object = object> extends OutilBase<T> {
  genre: 'consultation';
  parametres: SchemaOutil;
  /** Paramètres jamais demandés, avec leur valeur quand l'écran lance la lecture. */
  defauts?: Record<string, unknown>;
  /** Pour une lecture montrée à l'écran avec ses boutons : le modèle n'en reçoit pas le contenu. */
  document?(arguments_: T): DocumentAffiche;
  executer(arguments_: T, contexte: ContexteOutil): Promise<unknown>;
}

/** Écriture : `preparer` ne fait que lire ; `executer` n'est appelé qu'après confirmation. */
export interface OutilAction<T extends object = object> extends OutilBase<T> {
  genre: 'action';
  /** Droits de consulter ce que la carte affiche : exigés en plus de `permissions`. */
  consulte: readonly PermissionCode[];
  /** Route de l'API qui fait la même chose : mêmes droits et même libellé de journal, vérifiés par un test. */
  route: string;
  /** Libellé écrit dans le journal des actions, suivi de « (assistant) ». */
  libelleJournal: string;
  /** Décision sur laquelle on ne revient pas : une seule carte par réponse. */
  definitive?: boolean;
  /** Fichier à joindre avec « Confirmer ». */
  fichier?: { libelle: string; type: TypeFichier };
  /**
   * Contrôles sur les valeurs déjà connues, même s'il en manque : un message par champ refusé.
   * L'écran les demande après chaque groupe de champs.
   */
  controler?(connues: Valeurs): Promise<Record<string, string>>;
  /**
   * Pour une modification à plusieurs champs : valeurs d'aujourd'hui, `''` si aucune. Lu quand les champs
   * obligatoires sont connus. Si aucun de ces champs n'est donné, l'écran demande ce qui change.
   */
  actuels?(connues: Valeurs): Promise<Record<string, string>>;
  /** @throws ValeurRefusee si une valeur ne convient pas : l'écran la redemande. */
  preparer(arguments_: T, contexte: ContexteOutil): Promise<Proposition>;
  /** Renvoie la phrase affichée à l'utilisateur. */
  executer(arguments_: T, contexte: ContexteOutil, version?: Date): Promise<string>;
}

export type Outil = OutilConsultation<never> | OutilAction<never>;

/** Droits exigés avant même de connaître les arguments. */
export const droitsExiges = (outil: Outil): readonly PermissionCode[] =>
  outil.genre === 'action' ? [...outil.permissions, ...outil.consulte] : outil.permissions;

/** Déclarent un outil en gardant le type de ses arguments à l'intérieur. */
export const consultation = <T extends object>(outil: Omit<OutilConsultation<T>, 'genre'>): Outil =>
  ({ ...outil, genre: 'consultation' }) as Outil;
export const action = <T extends object>(outil: Omit<OutilAction<T>, 'genre'>): Outil =>
  ({ ...outil, genre: 'action' }) as Outil;

/**
 * Schéma strict : toutes les propriétés sont exigées et une valeur inconnue vaut
 * `null`. Les `null` sont retirés avant la validation.
 */
export const schema = (properties: Record<string, unknown>): SchemaOutil => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});

export const texte = (description: string) => ({ type: 'string', description });
export const entier = (description: string) => ({ type: 'integer', description });
export const choix = (valeurs: readonly string[], description: string) => ({
  type: 'string',
  enum: [...valeurs],
  description,
});
/** Rend une propriété facultative : `null` est admis. */
export const facultatif = (propriete: { type: string; description: string; enum?: string[] }) => ({
  ...propriete,
  type: [propriete.type, 'null'],
  ...(propriete.enum && { enum: [...propriete.enum, null] }),
  description: `${propriete.description} null si inconnu.`,
});
