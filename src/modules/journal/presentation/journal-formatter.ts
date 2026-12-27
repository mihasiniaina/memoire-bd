import type { OperationJournal } from '../../../generated/prisma/enums.js';
import {
  ANCIENS_LIBELLES,
  COLONNES,
  COLONNES_MASQUEES,
  formaterValeur,
  FUSEAU_HORAIRE,
  libelleColonne,
  OPERATIONS,
  TABLES,
  type Instantane,
  type References,
} from './journal-libelles.js';

/** Ligne brute du journal, telle que lue en base. */
export interface EntreeJournal {
  dateAction: Date;
  schemaCible: string;
  tableCible: string;
  operation: OperationJournal;
  actionMetier: string | null;
  anciennesValeurs: unknown;
  nouvellesValeurs: unknown;
  champsModifies: string[];
  transactionId: bigint;
  utilisateurNom: string;
}

/** Changement d'un champ, avec ses valeurs avant et après mise en forme. */
export interface ModificationLisible {
  champ: string;
  avant: string | null;
  apres: string | null;
}

/** Écriture sur une ligne : opération, élément, désignation et champs modifiés. */
export interface DetailLisible {
  operation: string;
  element: string;
  designation: string;
  modifications: ModificationLisible[];
}

/** Action métier : date, auteur, libellé et détail des écritures. */
export interface ActionLisible {
  date: string;
  utilisateur: string;
  action: string;
  details: DetailLisible[];
}

/** Opérations de suppression dont le changement de statut est déjà exprimé par l'opération. */
const OPERATIONS_STATUT = new Set<OperationJournal>([
  'DEMANDE_SUPPRESSION',
  'SUPPRESSION_APPROUVEE',
  'SUPPRESSION_REFUSEE',
]);

/** Renvoie l'objet des valeurs, ou un objet vide si elles sont absentes. */
const instantane = (valeur: unknown): Instantane =>
  valeur !== null && typeof valeur === 'object' ? (valeur as Instantane) : {};

/** Clé `schema.table` de l'entrée, utilisée dans `TABLES`. */
const cleTable = (e: Pick<EntreeJournal, 'schemaCible' | 'tableCible'>) =>
  `${e.schemaCible}.${e.tableCible}`;

/** Clés à résoudre en base pour une série d'entrées : référence → clés. */
export function referencesNecessaires(
  entrees: readonly EntreeJournal[],
): Map<string, Set<string>> {
  const besoins = new Map<string, Set<string>>();
  const ajouter = (reference: string, valeur: unknown) => {
    if (valeur === null || valeur === undefined || valeur === '') return;
    if (!besoins.has(reference)) besoins.set(reference, new Set());
    besoins.get(reference)!.add(String(valeur));
  };
  for (const e of entrees) {
    const table = TABLES[cleTable(e)];
    if (!table) continue;
    const ancien = instantane(e.anciennesValeurs);
    const nouveau = instantane(e.nouvellesValeurs);
    const colonnes = {
      ...table.referencesDesignation,
      ...table.clesEtrangeres,
    };
    for (const [colonne, reference] of Object.entries(colonnes)) {
      ajouter(reference, ancien[colonne]);
      ajouter(reference, nouveau[colonne]);
    }
  }
  return besoins;
}

/** Affiche une clé étrangère par son libellé résolu, sinon la valeur mise en forme. */
function valeurLisible(
  table: string,
  colonne: string,
  valeur: unknown,
  refs: References,
): string {
  const reference = TABLES[table]?.clesEtrangeres?.[colonne];
  if (reference && valeur !== null && valeur !== undefined) {
    const libelle = refs.get(reference)?.get(String(valeur));
    if (libelle) return libelle;
  }
  return formaterValeur(colonne, valeur);
}

/** Ordre d'affichage : celui du dictionnaire COLONNES, puis les autres. */
const ORDRE_COLONNES = new Map(Object.keys(COLONNES).map((c, i) => [c, i]));
const rang = (colonne: string) => ORDRE_COLONNES.get(colonne) ?? Number.MAX_SAFE_INTEGER;

/**
 * Liste les champs à afficher : tous les champs renseignés pour une création, aucun
 * pour une suppression physique, sinon les champs modifiés. Les colonnes masquées
 * sont retirées et l'ordre suit `COLONNES`.
 */
function modifications(e: EntreeJournal, refs: References): ModificationLisible[] {
  const table = cleTable(e);
  const ancien = instantane(e.anciennesValeurs);
  const nouveau = instantane(e.nouvellesValeurs);

  const colonnes =
    e.operation === 'CREATION'
      ? Object.keys(nouveau).filter((c) => nouveau[c] !== null && nouveau[c] !== '')
      : e.operation === 'SUPPRESSION_PHYSIQUE'
        ? []
        : e.champsModifies;

  return [...colonnes]
    .sort((a, b) => rang(a) - rang(b))
    .filter((c) => !COLONNES_MASQUEES.has(c) && !TABLES[table]?.colonnesMasquees?.includes(c))
    .filter((c) => !(OPERATIONS_STATUT.has(e.operation) && c === 'suppressionStatut'))
    .map((c) => ({
      champ: libelleColonne(c),
      avant:
        e.operation === 'CREATION' ? null : valeurLisible(table, c, ancien[c], refs),
      apres: valeurLisible(table, c, nouveau[c], refs),
    }));
}

/** Traduit une entrée du journal en détail lisible (opération, élément, désignation, modifications). */
export function detailLisible(e: EntreeJournal, refs: References): DetailLisible {
  const definition = TABLES[cleTable(e)];
  const ligne = {
    ...instantane(e.anciennesValeurs),
    ...instantane(e.nouvellesValeurs),
  };
  return {
    operation: definition?.operations?.[e.operation] ?? OPERATIONS[e.operation],
    element: definition?.libelle ?? libelleColonne(e.tableCible),
    designation: definition?.designation(ligne, refs) || '—',
    modifications: modifications(e, refs),
  };
}

/** Formate une date courte en français, dans le fuseau d'Antananarivo. */
export const formaterDate = (date: Date): string =>
  date.toLocaleString('fr-FR', {
    timeZone: FUSEAU_HORAIRE,
    dateStyle: 'short',
    timeStyle: 'short',
  });

/**
 * Regroupe les entrées par transaction : une action métier = un libellé, un
 * auteur, une date et la liste des données touchées. Sans libellé métier, on
 * nomme l'action par sa première écriture (« Création : Agent »).
 */
export function regrouper(
  entrees: readonly EntreeJournal[],
  refs: References,
): ActionLisible[] {
  const groupes = new Map<string, EntreeJournal[]>();
  for (const e of entrees) {
    const cle = e.transactionId.toString();
    if (!groupes.has(cle)) groupes.set(cle, []);
    groupes.get(cle)!.push(e);
  }
  return [...groupes.values()].map((groupe) => {
    const premiere = groupe[0];
    const details = groupe.map((e) => detailLisible(e, refs));
    const { actionMetier } = premiere;
    return {
      date: formaterDate(premiere.dateAction),
      utilisateur: premiere.utilisateurNom,
      action:
        actionMetier === null
          ? `${details[0].operation} : ${details[0].element}`
          : (ANCIENS_LIBELLES[actionMetier] ?? actionMetier),
      details,
    };
  });
}
