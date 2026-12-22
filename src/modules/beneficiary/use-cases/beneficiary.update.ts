import { Injectable } from '@nestjs/common';
import { BeneficiaryRepository } from '../repositories/beneficiary.repository.js';
import type {
  ReadBeneficiary,
  UpdateObservationBeneficiary,
} from '../types/beneficiary.types.js';
import { NotificationService } from '../../notification/notification.service.js';
import { verifierVersion } from '../../../common/concurrence/version.js';

/** Modification d'un bénéficiaire. */
@Injectable()
export class UpdateBeneficiaryUseCase {
  constructor(
    private readonly beneficiaryRepository: BeneficiaryRepository,
    private readonly notifications: NotificationService,
  ) {}

  /**
   * Remplace l'observation de l'IDP (absente devient `null`) et enregistre la
   * notification `BENEFICIAIRE_MODIFIE`.
   *
   * @param idp - IDP du bénéficiaire.
   * @param input - Nouvelle observation.
   * @throws RecordNotFoundError si l'IDP n'existe pas.
   */
  async updateObservation(
    idp: string,
    input: UpdateObservationBeneficiary,
    version?: Date,
  ): Promise<ReadBeneficiary> {
    return this.notifications.executerEtNotifier(
      async (tx) => {
        await verifierVersion(tx, '"pec"."beneficiaires"', 'idp', idp, version);
        return this.beneficiaryRepository.updateObservation(
          idp,
          { observationIDP: input.observationIDP ?? null },
          tx,
        );
      },
      (r) => ({
        type: 'BENEFICIAIRE_MODIFIE',
        ressourceId: r.idp,
        libelle: r.idp,
        payload: { champsModifies: ['observationIDP'] },
      }),
    );
  }
}
