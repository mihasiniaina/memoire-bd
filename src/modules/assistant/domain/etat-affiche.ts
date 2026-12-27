import type { ReadAttestation } from '../../attestation/types/attestation.types.js';

export const ETATS = ['EN_ATTENTE', 'VALIDEE', 'REFUSEE', 'UTILISEE', 'EXPIREE'] as const;
export type EtatAffiche = (typeof ETATS)[number];

export const NOMS_ETATS: Record<EtatAffiche, string> = {
  EN_ATTENTE: 'En attente', VALIDEE: 'Validée', REFUSEE: 'Refusée', UTILISEE: 'Utilisée', EXPIREE: 'Expirée',
};

/** Jour d'une colonne `date`, sans heure. */
export const jour = (date: Date | null) => date?.toISOString().slice(0, 10) ?? null;
/** `2026-12-28` → `28/12/2026`. */
export const enClair = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/');

/** Jour d'une date reçue en texte ou déjà convertie. */
export const enJour = (valeur: unknown) => (valeur === undefined ? undefined : jour(new Date(valeur as string | Date))!);

/** États affichés par l'application : « utilisée » et « expirée » se déduisent des dates. */
export function etatAffiche(a: ReadAttestation, aujourdhui: string): EtatAffiche {
  if (a.statut !== 'VALIDEE') return a.statut;
  if (a.dateUtilisation) return 'UTILISEE';
  return a.dateExpiration && jour(a.dateExpiration)! < aujourdhui ? 'EXPIREE' : 'VALIDEE';
}

/** Numéro affiché par les pages : année de la demande, puis identifiant sur trois chiffres. */
export const referenceDe = ({ id, createdAt }: Pick<ReadAttestation, 'id' | 'createdAt'>) =>
  `${createdAt.getUTCFullYear()} - ${String(id).padStart(3, '0')}`;

/** Lit « 412 », « 2026 - 412 » ou « 2026-412 » ; `null` pour un nom. */
export function lireNumero(saisie: string): { id: number; annee?: number } | null {
  const lu = /^(?:n°\s*)?(?:(\d{4})\s*-\s*)?0*([1-9]\d{0,8})$/i.exec(saisie.trim());
  return lu && { id: Number(lu[2]), ...(lu[1] && { annee: Number(lu[1]) }) };
}
