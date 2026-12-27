import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { NotificationService } from '../../notification/notification.service.js';
import { AttestationRepository } from '../repositories/attestation.repository.js';
import { MotifRefusRepository } from '../repositories/motif-refus.repository.js';
import { AttestationPdfService } from '../services/attesatation-pdf.service.js';
import { verifierVersion } from '../../../common/concurrence/version.js';
import type { DbClient } from '../../../infrastructure/prisma/db-client.type.js';
import {
  StatutAttestation,
  type ReadAttestation,
  type RefusAttestation,
} from '../types/attestation.types.js';
import {
  etatAttestation,
  type EtatAttestation,
} from '../domain/etat-attestation.js';

type Transition = (etat: EtatAttestation) => ReturnType<EtatAttestation['valider']>;

/** Décision sur une attestation : validation ou refus. */
@Injectable()
export class ReviewAttestationUseCase {
  private readonly logger = new Logger(ReviewAttestationUseCase.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly attestationRepository: AttestationRepository,
    private readonly motifs: MotifRefusRepository,
    private readonly pdf: AttestationPdfService,
    private readonly notifications: NotificationService,
  ) {}

  /**
   * Valide l'attestation, date la validation et notifie le demandeur
   * (`ATTESTATION_VALIDEE`).
   *
   * @throws RecordNotFoundError si l'attestation n'existe pas.
   * @throws PreconditionFailedException (412) si `version` ne correspond plus.
   * @throws TransitionAttestationInterditeError (409) si son état l'interdit.
   */
  async approve(attestationId: number, version?: Date): Promise<ReadAttestation> {
    const { decidee } = await this.decider(attestationId, version, (etat) => etat.valider());
    return decidee;
  }

  /**
   * Refuse l'attestation et notifie le demandeur (`ATTESTATION_REFUSEE`). Le motif
   * est créé s'il est nouveau, sinon sa formulation d'origine est reprise. Le PDF
   * est supprimé une fois le refus enregistré.
   *
   * @throws RecordNotFoundError si l'attestation n'existe pas.
   * @throws PreconditionFailedException (412) si `version` ne correspond plus.
   * @throws TransitionAttestationInterditeError (409) si son état l'interdit.
   */
  async reject(
    attestationId: number,
    motif: string,
    explication: string | null = null,
    version?: Date,
  ): Promise<ReadAttestation> {
    const { decidee, ancienPdf } = await this.decider(
      attestationId,
      version,
      (etat) => etat.refuser(),
      async (tx) => ({
        motifRefusID: await this.motifs.trouverOuCreer(motif, tx),
        explication,
      }),
    );
    if (ancienPdf) {
      // Le refus est déjà enregistré : un fichier resté sur le disque ne doit pas l'annuler.
      await this.pdf.delete(ancienPdf).catch((error: unknown) => {
        this.logger.warn(`PDF de l'attestation ${attestationId} non supprimé : ${String(error)}`);
      });
    }
    return decidee;
  }

  /**
   * Demande la transition à l'état courant (patron État), l'applique de façon
   * atomique, puis prévient le demandeur dans la même transaction.
   */
  private async decider(
    attestationId: number,
    version: Date | undefined,
    transition: Transition,
    preparerRefus?: (tx: DbClient) => Promise<RefusAttestation>,
  ): Promise<{ decidee: ReadAttestation; ancienPdf: string | null }> {
    const resultat = await this.prisma.$transaction(async (tx) => {
      const actuelle = await this.attestationRepository.findById(attestationId, tx);
      const statut = transition(etatAttestation(actuelle.statut));
      // Après l'état : « déjà validée » est plus utile que « modifiée entre-temps ».
      await verifierVersion(tx, '"pec"."attestations"', 'id', attestationId, version);
      const decidee = await this.attestationRepository.transitionStatus(
        attestationId,
        actuelle.statut,
        statut,
        tx,
        await preparerRefus?.(tx),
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
      return { decidee, ancienPdf: actuelle.attestationPath };
    });
    this.notifications.publier();
    return resultat;
  }
}
