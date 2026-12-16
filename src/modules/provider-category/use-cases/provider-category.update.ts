import { Injectable } from '@nestjs/common';
import { ProviderCategoryRepository } from '../repositories/provider-category.repository.js';
import type {
  ReadProviderCategory,
  UpdatePartialProviderCategory,
} from '../types/provider-category.types.js';
import { NotificationService, champsFournis } from '../../notification/notification.service.js';

@Injectable()
export class UpdateProviderCategoryUseCase {
  constructor(
    private readonly providerCategoryRepository: ProviderCategoryRepository,
    private readonly notifications: NotificationService,
  ) {}

  async updatePartial(
    id: number,
    input: UpdatePartialProviderCategory,
  ): Promise<ReadProviderCategory> {
    // No fields were provided: skip an unnecessary UPDATE and return the existing record.
    if (input.nom == null) {
      return this.providerCategoryRepository.findById(id);
    }
    return this.notifications.executerEtNotifier(
      (tx) => this.providerCategoryRepository.updatePartial(id, input, tx),
      (r) => ({
        type: 'CATEGORIE_PRESTATAIRE_MODIFIE',
        ressourceId: String(r.id),
        libelle: r.nom,
        payload: { champsModifies: champsFournis(input) },
      }),
    );
  }
}
