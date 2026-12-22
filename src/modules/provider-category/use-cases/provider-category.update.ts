import { Injectable } from '@nestjs/common';
import { ProviderCategoryRepository } from '../repositories/provider-category.repository.js';
import type {
  ReadProviderCategory,
  UpdatePartialProviderCategory,
} from '../types/provider-category.types.js';
import { NotificationService, champsFournis } from '../../notification/notification.service.js';
import { verifierVersion } from '../../../common/concurrence/version.js';

/** Modification d'une catégorie de prestataire. */
@Injectable()
export class UpdateProviderCategoryUseCase {
  constructor(
    private readonly providerCategoryRepository: ProviderCategoryRepository,
    private readonly notifications: NotificationService,
  ) {}

  /**
   * Renomme la catégorie et enregistre la notification `CATEGORIE_PRESTATAIRE_MODIFIE`.
   * Sans nouveau nom, renvoie la catégorie inchangée.
   *
   * @throws RecordNotFoundError si la catégorie n'existe pas.
   */
  async updatePartial(
    id: number,
    input: UpdatePartialProviderCategory,
    version?: Date,
  ): Promise<ReadProviderCategory> {
    // Aucun champ fourni : on évite un UPDATE inutile et on renvoie l'enregistrement existant.
    if (input.nom == null) {
      return this.providerCategoryRepository.findById(id);
    }
    return this.notifications.executerEtNotifier(
      async (tx) => {
        await verifierVersion(tx, '"pec"."categories_prestataire"', 'id', id, version);
        return this.providerCategoryRepository.updatePartial(id, input, tx);
      },
      (r) => ({
        type: 'CATEGORIE_PRESTATAIRE_MODIFIE',
        ressourceId: String(r.id),
        libelle: r.nom,
        payload: { champsModifies: champsFournis(input) },
      }),
    );
  }
}
