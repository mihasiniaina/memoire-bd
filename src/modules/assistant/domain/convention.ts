import { jour } from './etat-affiche.js';

export const ETATS_CONVENTION = ['EN_COURS', 'A_RENOUVELER', 'EXPIREE'] as const;
export type EtatConvention = (typeof ETATS_CONVENTION)[number];

export const NOMS_CONVENTION: Record<EtatConvention, string> = {
  EN_COURS: 'En cours', A_RENOUVELER: 'Expire bientôt', EXPIREE: 'Expirée',
};

/** Même règle que la page Prestataires : valable jusqu'au soir du dernier jour, à renouveler dans les 60 jours. */
const JOURS_AVANT_FIN = 60;

export function etatConvention(fin: Date, aujourdhui: string): EtatConvention {
  const jours = (Date.parse(jour(fin)!) - Date.parse(aujourdhui)) / 86_400_000;
  if (jours < 0) return 'EXPIREE';
  return jours < JOURS_AVANT_FIN ? 'A_RENOUVELER' : 'EN_COURS';
}
