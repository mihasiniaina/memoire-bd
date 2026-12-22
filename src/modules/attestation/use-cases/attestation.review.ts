import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { NotificationService } from '../../notification/notification.service.js';
import { AttestationRepository } from '../repositories/attestation.repository.js';
import {
  StatutAttestation,
  type ReadAttestation,
} from '../types/attestation.types.js';
import {
  etatAttestation,
  type EtatAttestation,
} from '../domain/etat-attestation.js';

type Transition = (etat: EtatAttestation) => ReturnType<EtatAttestation['valider']>;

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
   * @throws TransitionAttestationInterditeError (409) si son état l'interdit.
   */
  async approve(attestationId: number): Promise<ReadAttestation> {
    return this.decider(attestationId, (etat) => etat.valider());
  }

  /**
   * Refuse l'attestation et notifie le demandeur (`ATTESTATION_REFUSEE`).
   *
   * @throws RecordNotFoundError si l'attestation n'existe pas.
   * @throws TransitionAttestationInterditeError (409) si son état l'interdit.
   */
  async reject(attestationId: number): Promise<ReadAttestation> {
    return this.decider(attestationId, (etat) => etat.refuser());
  }

  /**
   * Demande la transition à l'état courant (patron État), l'applique de façon
   * atomique, puis prévient le demandeur dans la même transaction.
   */
  private async decider(
    attestationId: number,
    transition: Transition,
  ): Promise<ReadAttestation> {
    const attestation = await this.prisma.$transaction(async (tx) => {
      const actuelle = await this.attestationRepository.findById(attestationId, tx);
      const statut = transition(etatAttestation(actuelle.statut));
      const decidee = await this.attestationRepository.transitionStatus(
        attestationId,
        actuelle.statut,
        statut,
        tx,
      );
      if (!decidee) {
        // Décidée par quelqu'un d'autre entre la lecture et l'écriture :
        // l'état relu refuse la transition et lève le 409.
        const relue = await this.attestationRepository.findById(attestationId, tx);
        transition(etatAttestation(relue.statut));
        throw new Error('Transition concurrente non résolue.');
      }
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
