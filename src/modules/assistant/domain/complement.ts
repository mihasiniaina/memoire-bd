import { schema, texte, type Outil, type OutilConsultation } from './outil.js';

export type TypeChamp = 'periode' | 'texte' | 'choix' | 'personne' | 'prestataire';

export interface OptionChamp {
  valeur: string;
  libelle: string;
}

/** Ce que l'écran demande pour remplir un ou plusieurs paramètres d'un outil. */
export interface Champ {
  type: TypeChamp;
  /** Nom du paramètre. Une période remplit `du` et `au`. */
  nom: string;
  libelle: string;
  question: string;
  facultatif?: boolean;
  /** Valeurs possibles d'un `choix`, lues au moment de l'affichage. */
  options?: () => Promise<OptionChamp[]>;
}

export type Valeurs = Record<string, string | number>;

export interface ChampAffiche {
  type: TypeChamp;
  nom: string;
  libelle: string;
  question: string;
  obligatoire: boolean;
  options?: OptionChamp[];
}

/** Demande à compléter, ou complétée quand `demandes` est vide. Gardée dans la conversation. */
export interface Complement {
  outil: string;
  titre: string;
  champs: ChampAffiche[];
  /** Champs dont l'écran affiche le moyen de saisie. */
  demandes: string[];
  /** Paramètres connus et vérifiés. */
  valeurs: Valeurs;
  /** Texte affiché pour chaque champ connu. */
  libelles: Record<string, string>;
  /** Nom à chercher, quand la personne ou le prestataire n'est pas identifié. */
  recherches: Record<string, string>;
}

export const parametresDe = ({ type, nom }: Pick<Champ, 'type' | 'nom'>): string[] => (type === 'periode' ? ['du', 'au'] : [nom]);

export const COMPLETER_DEMANDE = {
  nom: 'completer_demande',
  description:
    'À appeler quand tu sais quel outil de lecture utiliser mais qu’il manque une information pour l’appeler. L’application affiche elle-même le moyen de la donner (mois, liste, recherche d’une personne) et attend la réponse.',
  parametres: schema({
    outil: texte('Nom exact de l’outil de lecture à compléter.'),
    valeurs: {
      type: 'array',
      description: 'Paramètres que l’utilisateur a donnés, et seulement ceux-là. Liste vide si aucun.',
      items: schema({
        parametre: texte('Nom exact du paramètre de l’outil.'),
        valeur: texte('Sa valeur. Pour idpBeneficiaire ou prestataireID, le nom écrit par l’utilisateur convient si l’identifiant est inconnu.'),
      }),
    },
    demander: {
      type: 'array',
      description: 'Noms des paramètres facultatifs à demander aussi, parce qu’ils changent la réponse. Les obligatoires sont toujours demandés.',
      items: { type: 'string' },
    },
  }),
};

/** Valeurs simples seulement : le reste vient d'une erreur du modèle ou de la page. */
export const garderValeurs = (bruts: unknown): Valeurs =>
  Object.fromEntries(
    Object.entries((bruts ?? {}) as object).filter(
      ([, valeur]) => (typeof valeur === 'string' && valeur.trim() !== '') || Number.isFinite(valeur),
    ),
  );

/** Forme envoyée par le modèle, lue sans lui faire confiance. */
export function lireDemande(bruts: unknown): { outil: string; valeurs: Valeurs; demander: string[] } {
  const { outil, valeurs, demander } = (bruts ?? {}) as { outil?: unknown; valeurs?: unknown; demander?: unknown };
  const paires = (Array.isArray(valeurs) ? valeurs : []).map((paire) => {
    const { parametre, valeur } = (paire ?? {}) as { parametre?: unknown; valeur?: unknown };
    return [String(parametre), valeur] as const;
  });
  return {
    outil: typeof outil === 'string' ? outil : '',
    valeurs: garderValeurs(Object.fromEntries(paires)),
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
  const identifiant = type === 'personne' || type === 'prestataire' ? ` (identifiant ${valeurs[nom]})` : '';
  return `${libelle} : ${libelles[nom]}${identifiant}`;
};
const connus = (complement: Complement): string[] =>
  complement.champs.filter(({ nom }) => nom in complement.libelles).map((champ) => ligne(complement, champ));

/** Trace de la demande, relue par le modèle aux questions suivantes. */
export const texteDemande = (complement: Complement): string => {
  const demandes = complement.champs.filter(({ nom }) => complement.demandes.includes(nom)).map(({ libelle }) => libelle);
  return [`Informations demandées pour « ${complement.titre} » : ${demandes.join(', ')}.`, ...connus(complement)].join('\n');
};

/** Message de l'utilisateur, écrit pour lui à partir de ses choix. */
export const texteReponse = (complement: Complement): string => {
  const lignes = connus(complement);
  return [complement.titre, ...(lignes.length ? lignes : ['Sans critère'])].join('\n');
};
