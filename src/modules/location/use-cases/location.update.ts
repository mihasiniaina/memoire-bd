import { Injectable } from '@nestjs/common';
import { LocationRepository } from '../repositories/location.repository.js';
import type { ReadLieu, UpdatePartialLieu } from '../types/location.types.js';
import { NotificationService, champsFournis } from '../../notification/notification.service.js';

/** Modification d'un lieu. */
@Injectable()
export class UpdateLieuUseCase {
  constructor(
    private readonly lieuRepository: LocationRepository,
    private readonly notifications: NotificationService,
  ) {}

  /**
   * Renomme le lieu et enregistre la notification `LIEU_MODIFIE`.
   * Sans nouveau nom, renvoie le lieu inchangé.
   *
   * @throws RecordNotFoundError si le lieu n'existe pas.
   */
  async updatePartial(id: number, input: UpdatePartialLieu): Promise<ReadLieu> {
    if (input.nom == null) {
      return this.lieuRepository.findById(id);
    }
    return this.notifications.executerEtNotifier(
      (tx) => this.lieuRepository.updatePartial(id, input, tx),
      (r) => ({
        type: 'LIEU_MODIFIE',
        ressourceId: String(r.id),
        libelle: r.nom,
        payload: { champsModifies: champsFournis(input) },
      }),
    );
  }
}
