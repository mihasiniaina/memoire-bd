import { Injectable } from '@nestjs/common';
import { BeneficiaryRepository } from '../repositories/beneficiary.repository.js';
import type {
  ReadBeneficiary,
  UpdateObservationBeneficiary,
} from '../types/beneficiary.types.js';
import { NotificationService } from '../../notification/notification.service.js';

@Injectable()
export class UpdateBeneficiaryUseCase {
  constructor(
    private readonly beneficiaryRepository: BeneficiaryRepository,
    private readonly notifications: NotificationService,
  ) {}

  async updateObservation(
    idp: string,
    input: UpdateObservationBeneficiary,
  ): Promise<ReadBeneficiary> {
    return this.notifications.executerEtNotifier(
      (tx) =>
        this.beneficiaryRepository.updateObservation(
          idp,
          { observationIDP: input.observationIDP ?? null },
          tx,
        ),
      (r) => ({
        type: 'BENEFICIAIRE_MODIFIE',
        ressourceId: r.idp,
        libelle: r.idp,
        payload: { champsModifies: ['observationIDP'] },
      }),
    );
  }
}
