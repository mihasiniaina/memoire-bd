export const AVIS = ['A_GARDER', 'UTILE', 'A_EXAMINER', 'TROP_RECENT'] as const;
export type Avis = (typeof AVIS)[number];

/** Ce qui sert à juger un prestataire, toutes prestations confondues. */
export interface PrestataireAJuger {
  utilisees: number;
  /** Prestations que lui seul couvre dans sa ville. */
  seulPour: string[];
  /** Convention commencée depuis moins de 3 mois. */
  recent: boolean;
}

function mediane(valeurs: number[]): number {
  const tri = [...valeurs].sort((a, b) => a - b);
  const milieu = Math.floor(tri.length / 2);
  return tri.length % 2 ? tri[milieu] : (tri[milieu - 1] + tri[milieu]) / 2;
}

/**
 * Avis sur chaque prestataire, dans l'ordre reçu. Il aide à décider, il ne décide pas :
 * un prestataire peu utilisé reste « à garder » s'il est le seul de sa ville pour une
 * prestation. Est « à examiner » celui qui est remplaçable et n'a aucune utilisation, ou
 * moins de la moitié de la médiane des prestataires qui ne sont pas trop récents.
 */
export function jugerPrestataires(prestataires: PrestataireAJuger[]): Avis[] {
  const anciens = prestataires.filter(({ recent }) => !recent);
  const seuil = anciens.length ? mediane(anciens.map(({ utilisees }) => utilisees)) / 2 : 0;
  return prestataires.map(({ utilisees, seulPour, recent }) => {
    if (recent) return 'TROP_RECENT';
    if (seulPour.length > 0) return 'A_GARDER';
    return utilisees === 0 || utilisees < seuil ? 'A_EXAMINER' : 'UTILE';
  });
}
