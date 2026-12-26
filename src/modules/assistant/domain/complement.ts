import { BadRequestException } from '@nestjs/common';
import type { PermissionCode } from '../../securite/permissions/permission-codes.js';
import type { CodeFamille } from '../../beneficiary/types/idp.types.js';
import type { EtatAffiche } from './etat-affiche.js';
import { schema, texte, type Outil, type OutilConsultation } from './outil.js';

export const TYPES_CHAMP = ['periode', 'date', 'texte', 'choix', 'liste', 'personne', 'prestataire', 'attestation'] as const;
export type TypeChamp = (typeof TYPES_CHAMP)[number];

export interface OptionChamp {
  valeur: string;
  libelle: string;
  /** Autre façon de nommer la même option, par exemple un nom sans son code. */
  nom?: string;
  /** Mots de tous les jours pour la même option, comme « garçon » pour « Masculin ». */
  synonymes?: readonly string[];
  /** Valeur du champ `depend` avec laquelle cette option est possible, comme la direction d'un service. */
  pour?: string;
}

/** Ce que l'écran demande pour remplir un ou plusieurs paramètres d'un outil. */
export interface Champ {
  type: TypeChamp;
  /** Nom du paramètre. Une période remplit `du` et `au`. */
  nom: string;
  libelle: string;
  question: string;
  facultatif?: boolean;
  /** Petit groupe de champs demandés ensemble ; les groupes se suivent dans l'ordre des champs. */
  groupe?: string;
  /** Valeurs possibles d'un `choix` ou d'une `liste`, lues au moment de l'affichage ; `connues` : champs déjà vérifiés. */
  options?: (connues: Valeurs) => Promise<OptionChamp[]>;
  /** Champ dont dépendent les options : le changer change la liste. */
  depend?: string;
  /** Valeurs de `depend` avec lesquelles ce champ a un sens ; avec une autre, il n'est ni demandé ni gardé. */
  pour?: readonly string[];
  /** Lien de famille accepté pour une `personne` ; absent : tous. */
  parmi?: CodeFamille;
  /** Valeur proposée tant que l'utilisateur n'en a pas donné. */
  propose?: () => Promise<string>;
  /** Précision affichée sous le champ. */
  aide?: string;
  /** Précision donnée au modèle seulement, quand deux champs se ressemblent. */
  indice?: string;
  /** Jours permis d'une `date`, AAAA-MM-JJ inclus. */
  bornes?: () => Bornes;
  /** Longueur d'un `texte`, 100 par défaut. */
  longueur?: number;
  /** Texte sur plusieurs lignes. */
  long?: boolean;
  /** Une réponse vide efface la valeur. */
  vidable?: boolean;
  /** Réponses déjà données, à reprendre d'un clic. */
  suggestions?: () => Promise<string[]>;
  /** États acceptés d'une `attestation`. */
  etats?: readonly EtatAffiche[];
  /** Droit d'ajouter à une `liste` un nom qui n'est pas dans ses options. Seul l'utilisateur peut le faire, à l'écran. */
  ajout?: PermissionCode;
  /** `liste` à modifier : le modèle dit seulement ce qui change, le reste est gardé. */
  ecarts?: EcartsListe;
}

export interface EcartsListe {
  /** Paramètres donnés par le modèle à la place de la liste entière. */
  ajoutes: string;
  retires: string;
  /** Liste d'aujourd'hui ; absente tant que la fiche n'est pas choisie. */
  depart: (connues: Valeurs) => Promise<string[] | undefined>;
}

export interface Bornes {
  min?: string;
  max?: string;
}

export type Valeurs = Record<string, string | number | string[]>;

export interface ChampAffiche {
  type: TypeChamp;
  nom: string;
  libelle: string;
  question: string;
  obligatoire: boolean;
  options?: OptionChamp[];
  depend?: string;
  pour?: readonly string[];
  parmi?: CodeFamille;
  aide?: string;
  min?: string;
  max?: string;
  longueur?: number;
  long?: boolean;
  vidable?: boolean;
  suggestions?: string[];
  etats?: readonly EtatAffiche[];
  groupe?: string;
  /** Vrai si l'utilisateur peut ajouter un nom absent de la `liste`. */
  ajout?: boolean;
  /** Éléments cochés au départ d'une `liste` à modifier. */
  coches?: string[];
}

/** Demande à compléter, ou complétée quand `demandes` est vide. Gardée dans la conversation. */
export interface Complement {
  outil: string;
  titre: string;
  /** Absent des demandes enregistrées avant les actions : ce sont des lectures. */
  genre?: Outil['genre'];
  champs: ChampAffiche[];
  /** Champs dont l'écran affiche le moyen de saisie. */
  demandes: string[];
  /** Paramètres connus et vérifiés. */
  valeurs: Valeurs;
  /** Texte affiché pour chaque champ connu. */
  libelles: Record<string, string>;
  /** Nom à chercher, quand la personne ou le prestataire n'est pas identifié. */
  recherches: Record<string, string>;
  /** Pourquoi une valeur donnée est redemandée. */
  erreurs?: Record<string, string>;
  /** Valeurs d'aujourd'hui des champs qu'on peut changer : ce qui n'est pas choisi reste ainsi. */
  actuels?: Record<string, string>;
}

/** Valeurs refusées, avec un message par champ : l'écran l'affiche sous le champ. */
export class ValeurRefusee extends BadRequestException {
  constructor(readonly champs: Record<string, string>) {
    super({ statusCode: 400, message: Object.values(champs).join(' '), champs });
  }
}

export const parametresDe = ({ type, nom }: Pick<Champ, 'type' | 'nom'>): string[] => (type === 'periode' ? ['du', 'au'] : [nom]);

const VALEURS = {
  type: 'array',
  description: 'Paramètres que l’utilisateur a donnés, et seulement ceux-là. Liste vide si aucun.',
  items: schema({
    parametre: texte('Nom exact du paramètre.'),
    valeur: texte('Sa valeur. Si l’identifiant est inconnu, le nom écrit par l’utilisateur convient. Plusieurs valeurs : répète le paramètre.'),
  }),
};

export const PREPARER_ACTION = 'preparer_action';

/** Format attendu, dit au modèle seulement quand le libellé ne suffit pas. */
const FORMATS: Partial<Record<TypeChamp, string>> = { date: ', AAAA-MM-JJ', personne: ', nom ou matricule', attestation: ', numéro ou nom de la personne', liste: ', plusieurs possibles' };

const ligneParametre = ({ nom, libelle, type, facultatif, vidable, ecarts, indice }: Champ): string =>
  ecarts
    ? `${ecarts.ajoutes}? = ${libelle} à ajouter${FORMATS.liste} ; ${ecarts.retires}? = ${libelle} à retirer${FORMATS.liste}`
    : `${nom}${facultatif ? '?' : ''} = ${libelle}${FORMATS[type] ?? ''}${vidable ? ', vide pour effacer' : ''}${indice ? `, ${indice}` : ''}`;

/**
 * Une seule fonction pour toutes les actions permises : une par action userait la limite
 * gratuite à chaque question. `null` si l'utilisateur ne peut rien modifier.
 */
export function preparerAction(actions: readonly Outil[]) {
  if (actions.length === 0) return null;
  const lignes = actions.map(({ nom, titre, champs }) => `- ${nom} : ${titre} (${champs.map(ligneParametre).join(' ; ')})`);
  return {
    nom: PREPARER_ACTION,
    description: [
      'Prépare une modification demandée par l’utilisateur. RIEN n’est fait : l’application demande ce qui manque, puis affiche une carte que lui seul peut confirmer. À appeler même s’il manque des valeurs. Un appel par élément à créer ou modifier. Actions :',
      ...lignes,
    ].join('\n'),
    parametres: schema({
      action: { type: 'string', enum: actions.map(({ nom }) => nom), description: 'Nom de l’action.' },
      valeurs: VALEURS,
    }),
  };
}

export const COMPLETER_DEMANDE = {
  nom: 'completer_demande',
  description:
    'À appeler quand tu sais quel outil de lecture utiliser mais qu’il manque une information pour l’appeler, ou qu’un nom désigne plusieurs personnes. L’application affiche elle-même le moyen de la donner (mois, liste, recherche d’une personne) et attend la réponse.',
  parametres: schema({
    outil: texte('Nom exact de l’outil de lecture à compléter.'),
    valeurs: VALEURS,
    demander: {
      type: 'array',
      description: 'Noms des paramètres facultatifs à demander aussi. Liste vide si la question est complète sans eux : « combien d’attestations en attente ? » n’a besoin ni de mois ni de personne. Les obligatoires sont toujours demandés.',
      items: { type: 'string' },
    },
  }),
};

const LISTE_MAX = 100;

/**
 * Textes et nombres, ou listes de textes pour un champ `liste` : le reste vient d'une erreur du modèle ou de la page.
 * Un texte vide ne compte que s'il efface ; une liste vide est gardée pour être refusée.
 */
export const garderValeurs = (bruts: unknown, outil?: Outil): Valeurs => {
  const vidables = outil?.champs.filter(({ vidable }) => vidable).map(({ nom }) => nom) ?? [];
  const listes = outil?.champs.filter(({ type }) => type === 'liste').flatMap(({ nom, ecarts }) => [nom, ecarts?.ajoutes, ecarts?.retires]) ?? [];
  return Object.fromEntries(
    Object.entries((bruts ?? {}) as Record<string, unknown>).flatMap(([nom, brut]): [string, Valeurs[string]][] => {
      if (listes.includes(nom)) {
        const textes = (Array.isArray(brut) ? brut : [brut]).filter((v) => typeof v === 'string' && v.trim() !== '') as string[];
        return textes.length > 0 || Array.isArray(brut) ? [[nom, textes.slice(0, LISTE_MAX)]] : [];
      }
      // Paramètre répété par erreur : la dernière valeur compte.
      const valeur: unknown = Array.isArray(brut) ? brut.at(-1) : brut;
      if (typeof valeur === 'string') return valeur.trim() !== '' || vidables.includes(nom) ? [[nom, valeur]] : [];
      return Number.isFinite(valeur) ? [[nom, valeur as number]] : [];
    }),
  );
};

/** Forme envoyée par le modèle, lue sans lui faire confiance ; `valeurs` passe ensuite par `garderValeurs`. */
export function lireDemande(bruts: unknown): { outil: string; valeurs: Record<string, unknown>; demander: string[] } {
  const { action, outil = action, valeurs, demander } = (bruts ?? {}) as Record<string, unknown>;
  /** Un paramètre répété donne une liste. */
  const lues = new Map<string, unknown>();
  for (const paire of Array.isArray(valeurs) ? valeurs : []) {
    const { parametre, valeur } = (paire ?? {}) as { parametre?: unknown; valeur?: unknown };
    const nom = String(parametre);
    lues.set(nom, lues.has(nom) ? [lues.get(nom), valeur].flat() : valeur);
  }
  return {
    outil: typeof outil === 'string' ? outil : '',
    valeurs: Object.fromEntries(lues),
    demander: Array.isArray(demander) ? demander.filter((nom) => typeof nom === 'string') : [],
  };
}

/** Vrai si le modèle appelle un outil de lecture sans un paramètre obligatoire. */
export function estIncomplet(outil: Outil, bruts: unknown): outil is OutilConsultation<never> {
  if (outil.genre !== 'consultation') return false;
  const valeurs = garderValeurs(bruts);
  return outil.champs.some((champ) => !champ.facultatif && parametresDe(champ).some((nom) => !(nom in valeurs)));
}

const ligne = ({ valeurs, libelles }: Complement, { type, nom, libelle }: ChampAffiche): string => {
  // Une attestation n'en a pas besoin : son libellé commence par son numéro.
  const identifiant = type === 'personne' || type === 'prestataire' ? ` (identifiant ${valeurs[nom]})` : '';
  return `${libelle} : ${libelles[nom]}${identifiant}`;
};
const connus = (complement: Complement): string[] =>
  complement.champs.filter(({ nom }) => nom in complement.libelles).map((champ) => ligne(complement, champ));

/** Trace de la demande, relue par le modèle aux questions suivantes. */
export const texteDemande = (complement: Complement): string => {
  const demandes = complement.champs.filter(({ nom }) => complement.demandes.includes(nom)).map(({ libelle }) => libelle);
  const refus = Object.values(complement.erreurs ?? {}).map((raison) => `Refusé : ${raison}`);
  return [`Informations demandées pour « ${complement.titre} » : ${demandes.join(', ')}.`, ...connus(complement), ...refus].join('\n');
};

/** Message de l'utilisateur, écrit pour lui à partir de ses choix. */
export const texteReponse = (complement: Complement): string => {
  const lignes = connus(complement);
  return [complement.titre, ...(lignes.length ? lignes : ['Sans critère'])].join('\n');
};
