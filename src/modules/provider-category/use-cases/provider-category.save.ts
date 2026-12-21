import { Injectable } from '@nestjs/common';
import { ProviderCategoryRepository } from '../repositories/provider-category.repository.js';
import type {
  CreateProviderCategory,
  ReadProviderCategory,
} from '../types/provider-category.types.js';
import { NotificationService } from '../../notification/notification.service.js';

/** Création d'une catégorie de prestataire. */
@Injectable()
export class SaveProviderCategoryUseCase {
  constructor(
    private readonly providerCategoryRepository: ProviderCategoryRepository,
    private readonly notifications: NotificationService,
  ) {}

  /** Crée la catégorie et enregistre la notification `CATEGORIE_PRESTATAIRE_CREE`. */
  async execute(input: CreateProviderCategory): Promise<ReadProviderCategory> {
    return this.notifications.executerEtNotifier(
      (tx) => this.providerCategoryRepository.create(input, tx),
      (r) => ({ type: 'CATEGORIE_PRESTATAIRE_CREE', ressourceId: String(r.id), libelle: r.nom }),
    );
  }
}
