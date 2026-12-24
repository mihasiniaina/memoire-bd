import { BadRequestException, Injectable } from '@nestjs/common';
import { ProviderRepository } from '../repositories/provider.repository.js';
import type {
  ChoixPrestations,
  ReadProvider,
  UpdatePartialProvider,
} from '../types/provider.types.js';
import { NotificationService, champsFournis } from '../../notification/notification.service.js';
import { PrestationRepository } from '../../prestation/repositories/prestation.repository.js';
import { verifierVersion } from '../../../common/concurrence/version.js';

/** Modification d'un prestataire. */
@Injectable()
export class UpdateProviderUseCase {
  constructor(
    private readonly providerRepository: ProviderRepository,
    private readonly prestationRepository: PrestationRepository,
    private readonly notifications: NotificationService,
  ) {}

  /**
   * Modifie les champs fournis et enregistre la notification `PRESTATAIRE_MODIFIE`.
   * Sans champ fourni, renvoie le prestataire inchangé. `prestationIDs` remplace la
   * liste couverte ; absent, la liste est gardée et les nouveaux noms s'y ajoutent.
   *
   * @throws RecordNotFoundError si le prestataire n'existe pas.
   * @throws BadRequestException si le prestataire n'a plus aucune prestation.
   */
  async updatePartial(
    id: number,
    { prestationIDs, nouvellesPrestations, ...input }: UpdatePartialProvider & ChoixPrestations,
    version?: Date,
  ): Promise<ReadProvider> {
    const nouvelles = nouvellesPrestations ?? [];
    const prestationsFournies = prestationIDs != null || nouvelles.length > 0;
    const champsModifies = [...champsFournis(input), ...(prestationsFournies ? ['prestations'] : [])];
    // Aucun champ fourni : on évite un UPDATE inutile et on renvoie l'enregistrement existant.
    if (champsModifies.length === 0) {
      return this.providerRepository.findById(id);
    }
    return this.notifications.executerEtNotifier(
      async (tx) => {
        await verifierVersion(tx, '"pec"."prestataires"', 'id', id, version);
        if (!prestationsFournies) return this.providerRepository.updatePartial(id, input, tx);

        const gardees = prestationIDs ?? (await this.providerRepository.findById(id, tx)).prestations.map((p) => p.id);
        const choix = await this.prestationRepository.choisir(gardees, nouvelles, tx);
        if (choix.ids.length === 0) throw new BadRequestException('Choisissez au moins une prestation.');
        for (const { id: prestationId, nom } of choix.creees) {
          await this.notifications.enregistrer(
            { type: 'PRESTATION_CREE', ressourceId: String(prestationId), libelle: nom },
            tx,
          );
        }
        await this.providerRepository.remplacerPrestations(id, choix.ids, tx);
        return this.providerRepository.updatePartial(id, input, tx);
      },
      (r) => ({
        type: 'PRESTATAIRE_MODIFIE',
        ressourceId: String(r.id),
        libelle: r.nom,
        payload: { champsModifies },
      }),
    );
  }
}
