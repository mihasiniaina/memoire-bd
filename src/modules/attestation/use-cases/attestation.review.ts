import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { NotificationService } from '../../notification/notification.service.js';
import { AttestationRepository } from '../repositories/attestation.repository.js';
import {
  StatutAttestation,
  type ReadAttestation,
} from '../types/attestation.types.js';

/** Décision sur une attestation : validation ou refus. */
@Injectable()
export class ReviewAttestationUseCase {
  constructor(
    private readonly prisma: PrismaService,
    private readonly attestationRepository: AttestationRepository,
    private readonly notifications: NotificationService,
  ) {}

  /**
   * Valide l'attestation, date la validation et notifie le demandeur
   * (`ATTESTATION_VALIDEE`).
   *
   * @throws RecordNotFoundError si l'attestation n'existe pas.
   */
  async approve(attestationId: number): Promise<ReadAttestation> {
    return this.decider(attestationId, StatutAttestation.VALIDEE);
  }

  /**
   * Refuse l'attestation et notifie le demandeur (`ATTESTATION_REFUSEE`).
   *
   * @throws RecordNotFoundError si l'attestation n'existe pas.
   */
  async reject(attestationId: number): Promise<ReadAttestation> {
    return this.decider(attestationId, StatutAttestation.REFUSEE);
  }

  /** Change le statut et prévient le demandeur dans la même transaction. */
  private async decider(
    attestationId: number,
    statut: typeof StatutAttestation.VALIDEE | typeof StatutAttestation.REFUSEE,
  ): Promise<ReadAttestation> {
    const attestation = await this.prisma.$transaction(async (tx) => {
      const decidee = await this.attestationRepository.updateStatus(attestationId, statut, tx);
      const { createdBy, datePEC } = await tx.attestation.findUniqueOrThrow({
        where: { id: attestationId },
        select: { createdBy: true, datePEC: true },
      });
      await this.notifications.enregistrer(
        {
          type: statut === StatutAttestation.VALIDEE ? 'ATTESTATION_VALIDEE' : 'ATTESTATION_REFUSEE',
          ressourceId: String(attestationId),
          libelle: `${datePEC.getFullYear()} - ${attestationId}`,
          cibles: [createdBy],
        },
        tx,
      );
      return decidee;
    });
    this.notifications.publier();
    return attestation;
  }
}
