import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { AttestationRepository } from '../repositories/attestation.repository.js';
import { etatAttestation } from '../domain/etat-attestation.js';
import { jourLocal } from '../domain/validite.js';
import type { ReadAttestation } from '../types/attestation.types.js';

/** `2027-01-15` → `15/01/2027`. */
const enFrancais = (jour: Date) => jour.toISOString().slice(0, 10).split('-').reverse().join('/');

/**
 * Règles d'une utilisation, sans rien écrire.
 *
 * @throws TransitionAttestationInterditeError (409) si l'attestation n'est pas validée.
 * @throws ConflictException si elle est déjà utilisée.
 * @throws BadRequestException si la date précède le jour de la validation.
 */
export function verifierUtilisation({ statut, dateUtilisation, dateValidation }: ReadAttestation, jour: Date): void {
  etatAttestation(statut).verifierUtilisable();
  if (dateUtilisation) {
    throw new ConflictException(
      `Cette prise en charge a déjà été utilisée le ${enFrancais(dateUtilisation)}.`,
    );
  }
  const validation = dateValidation && jourLocal(dateValidation);
  if (validation && jour < validation) {
    throw new BadRequestException(
      `La date d’utilisation ne peut pas être antérieure à la validation (${enFrancais(validation)}).`,
    );
  }
}

/**
 * Simule l'utilisation d'une attestation validée. Rien n'est transmis au
 * prestataire. Une date postérieure à l'expiration est acceptée : le
 * dépassement se déduit des deux dates.
 */
@Injectable()
export class UseAttestationUseCase {
  constructor(
    private readonly prisma: PrismaService,
    private readonly attestationRepository: AttestationRepository,
  ) {}

  /**
   * Enregistre le jour d'utilisation, une seule fois.
   *
   * @throws RecordNotFoundError si l'attestation n'existe pas.
   * @throws TransitionAttestationInterditeError (409) si elle n'est pas validée.
   * @throws ConflictException si elle est déjà utilisée.
   * @throws BadRequestException si la date précède le jour de la validation.
   */
  async execute(id: number, date: Date): Promise<ReadAttestation> {
    const jour = new Date(`${date.toISOString().slice(0, 10)}T00:00:00.000Z`);
    return this.prisma.$transaction(async (tx) => {
      const attestation = await this.attestationRepository.findById(id, tx);
      verifierUtilisation(attestation, jour);

      const utilisee = await this.attestationRepository.marquerUtilisee(id, jour, tx);
      if (utilisee) return utilisee;
      // Utilisée par quelqu'un d'autre entre la lecture et l'écriture.
      verifierUtilisation(await this.attestationRepository.findById(id, tx), jour);
      throw new Error('Utilisation concurrente non résolue.');
    });
  }
}
