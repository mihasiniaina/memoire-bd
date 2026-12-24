import { BadRequestException } from '@nestjs/common';

/** Décalage fixe de Madagascar (UTC+3, sans heure d'été). */
const DECALAGE = '+03:00';
/** Période maximale consultable en une fois. */
export const MOIS_MAXIMUM = 12;

/** Bornes d'une période de mois entiers à Antananarivo : début inclus, fin exclue. */
export interface PeriodeMois {
  debut: Date;
  fin: Date;
  /** Chaque mois de la période (`AAAA-MM`), dans l'ordre. */
  mois: string[];
}

/**
 * Période du premier jour de `du` au dernier jour de `au` (`AAAA-MM`, inclus).
 *
 * @throws BadRequestException si la fin précède le début ou si la période dépasse 12 mois.
 */
export function periodeMois(du: string, au: string): PeriodeMois {
  const rang = (mois: string) => {
    const [annee, numero] = mois.split('-').map(Number);
    return annee * 12 + numero - 1;
  };
  const nom = (r: number) => `${String(Math.floor(r / 12)).padStart(4, '0')}-${String((r % 12) + 1).padStart(2, '0')}`;
  const premier = rang(du);
  const nombre = rang(au) - premier + 1;
  if (nombre < 1) throw new BadRequestException('Le mois de fin doit suivre le mois de début.');
  if (nombre > MOIS_MAXIMUM) {
    throw new BadRequestException(`La période est limitée à ${MOIS_MAXIMUM} mois.`);
  }
  const debutDe = (r: number) => new Date(`${nom(r)}-01T00:00:00${DECALAGE}`);
  return {
    debut: debutDe(premier),
    fin: debutDe(premier + nombre),
    mois: Array.from({ length: nombre }, (_, i) => nom(premier + i)),
  };
}
