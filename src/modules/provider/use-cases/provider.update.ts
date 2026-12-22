import { Injectable } from '@nestjs/common';
import { ProviderRepository } from '../repositories/provider.repository.js';
import type {
  ReadProvider,
  UpdatePartialProvider,
} from '../types/provider.types.js';
import { NotificationService, champsFournis } from '../../notification/notification.service.js';
import { verifierVersion } from '../../../common/concurrence/version.js';

/** Modification d'un prestataire. */
@Injectable()
export class UpdateProviderUseCase {
  constructor(
    private readonly providerRepository: ProviderRepository,
    private readonly notifications: NotificationService,
  ) {}

  /**
   * Modifie les champs fournis et enregistre la notification `PRESTATAIRE_MODIFIE`.
   * Sans champ fourni, renvoie le prestataire inchangé.
   *
   * @throws RecordNotFoundError si le prestataire n'existe pas.
   */
  async updatePartial(
    id: number,
    input: UpdatePartialProvider,
    version?: Date,
  ): Promise<ReadProvider> {
    // Aucun champ fourni : on évite un UPDATE inutile et on renvoie l'enregistrement existant.
    if (Object.values(input).every((value) => value === undefined)) {
      return this.providerRepository.findById(id);
    }
    return this.notifications.executerEtNotifier(
      async (tx) => {
        await verifierVersion(tx, '"pec"."prestataires"', 'id', id, version);
        return this.providerRepository.updatePartial(id, input, tx);
      },
      (r) => ({
        type: 'PRESTATAIRE_MODIFIE',
        ressourceId: String(r.id),
        libelle: r.nom,
        payload: { champsModifies: champsFournis(input) },
      }),
    );
  }
}
