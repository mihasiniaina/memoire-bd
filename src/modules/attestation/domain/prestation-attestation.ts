import { BadRequestException } from '@nestjs/common';
import type { ReadProvider } from '../../provider/types/provider.types.js';

/** Prestation enregistrée dans l'attestation : le lien et le nom au jour de la demande. */
export type PrestationAttestation = { prestationID: number; naturePrestation: string };

type Prestataire = Pick<ReadProvider, 'id' | 'nom' | 'prestations'>;

/**
 * Prestation choisie parmi celles du prestataire.
 *
 * @throws BadRequestException (400) si le prestataire ne la couvre pas.
 */
export function choisirPrestation(
  prestataire: Prestataire,
  prestationID: number,
): PrestationAttestation {
  const prestation = prestataire.prestations.find(({ id }) => id === prestationID);
  if (!prestation) {
    throw new BadRequestException(
      `« ${prestataire.nom} » ne couvre pas cette prestation. Choisissez-en une autre, ou ajoutez-la dans la fiche du prestataire.`,
    );
  }
  return { prestationID: prestation.id, naturePrestation: prestation.nom };
}

/**
 * Prestation à écrire lors d'une modification, ou `null` si elle ne change pas.
 * Tant que le prestataire et la prestation restent les mêmes, rien n'est revérifié :
 * une attestation garde sa prestation, même retirée du prestataire, renommée, ou
 * saisie en texte libre avant la liste.
 *
 * @param prestataire - Prestataire après modification.
 * @throws BadRequestException (400) si le prestataire ne couvre pas la prestation.
 */
export function changerPrestation(
  ancienne: { prestataireID: number; prestationID: number | null },
  prestataire: Prestataire,
  demandee?: number | null,
): PrestationAttestation | null {
  const prestationID = demandee ?? ancienne.prestationID;
  const memePrestation = prestationID === ancienne.prestationID;
  if (memePrestation && prestataire.id === ancienne.prestataireID) return null;
  if (prestationID === null) {
    throw new BadRequestException(
      'Choisissez une prestation du nouvel établissement.',
    );
  }
  const choisie = choisirPrestation(prestataire, prestationID);
  return memePrestation ? null : choisie;
}
