import { Injectable } from '@nestjs/common';
import { verifierVersion } from '../../../common/concurrence/version.js';
import { NotificationService, champsFournis } from '../../notification/notification.service.js';
import { PrestationRepository } from '../repositories/prestation.repository.js';
import type { ReadPrestation, UpdatePartialPrestation } from '../types/prestation.types.js';

/** Renommage d'une prestation. */
@Injectable()
export class UpdatePrestationUseCase {
  constructor(
    private readonly prestationRepository: PrestationRepository,
    private readonly notifications: NotificationService,
  ) {}

  /**
   * Renomme la prestation et enregistre la notification `PRESTATION_MODIFIE`.
   * Sans nouveau nom, renvoie la prestation inchangée. Les attestations déjà
   * créées gardent le nom qu'elle portait le jour de la demande.
   *
   * @throws RecordNotFoundError si la prestation n'existe pas.
   */
  async updatePartial(
    id: number,
    input: UpdatePartialPrestation,
    version?: Date,
  ): Promise<ReadPrestation> {
    if (input.nom == null) return this.prestationRepository.findById(id);
    return this.notifications.executerEtNotifier(
      async (tx) => {
        await verifierVersion(tx, '"pec"."prestations"', 'id', id, version);
        return this.prestationRepository.updatePartial(id, input, tx);
      },
      (r) => ({
        type: 'PRESTATION_MODIFIE',
        ressourceId: String(r.id),
        libelle: r.nom,
        payload: { champsModifies: champsFournis(input) },
      }),
    );
  }
}
