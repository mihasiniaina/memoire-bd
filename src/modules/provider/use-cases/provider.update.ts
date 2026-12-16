import { Injectable } from '@nestjs/common';
import { ProviderRepository } from '../repositories/provider.repository.js';
import type {
  ReadProvider,
  UpdatePartialProvider,
} from '../types/provider.types.js';
import { NotificationService, champsFournis } from '../../notification/notification.service.js';

@Injectable()
export class UpdateProviderUseCase {
  constructor(
    private readonly providerRepository: ProviderRepository,
    private readonly notifications: NotificationService,
  ) {}

  async updatePartial(
    id: number,
    input: UpdatePartialProvider,
  ): Promise<ReadProvider> {
    // No fields were provided: skip an unnecessary UPDATE and return the existing record.
    if (Object.values(input).every((value) => value === undefined)) {
      return this.providerRepository.findById(id);
    }
    return this.notifications.executerEtNotifier(
      (tx) => this.providerRepository.updatePartial(id, input, tx),
      (r) => ({
        type: 'PRESTATAIRE_MODIFIE',
        ressourceId: String(r.id),
        libelle: r.nom,
        payload: { champsModifies: champsFournis(input) },
      }),
    );
  }
}
