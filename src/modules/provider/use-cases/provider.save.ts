import { BadRequestException, Injectable } from '@nestjs/common';
import { ProviderRepository } from '../repositories/provider.repository.js';
import type { ChoixPrestations, CreateProvider, ReadProvider } from '../types/provider.types.js';
import { NotificationService } from '../../notification/notification.service.js';
import { PrestationRepository } from '../../prestation/repositories/prestation.repository.js';

/** Création d'un prestataire. */
@Injectable()
export class SaveProviderUseCase {
  constructor(
    private readonly providerRepository: ProviderRepository,
    private readonly prestationRepository: PrestationRepository,
    private readonly notifications: NotificationService,
  ) {}

  /**
   * Crée le prestataire et, dans la même transaction, les prestations ajoutées
   * depuis sa fiche. Notifie `PRESTATION_CREE` pour chacune, puis `PRESTATAIRE_CREE`.
   *
   * @param input - Données du prestataire et prestations couvertes.
   * @param conventionPath - Chemin du PDF de convention déjà enregistré.
   * @throws BadRequestException sans aucune prestation.
   */
  async execute(
    { prestationIDs, nouvellesPrestations, ...input }: Omit<CreateProvider, 'conventionPath'> & ChoixPrestations,
    conventionPath: string,
  ): Promise<ReadProvider> {
    return this.notifications.executerEtNotifier(
      async (tx) => {
        const choix = await this.prestationRepository.choisir(prestationIDs ?? [], nouvellesPrestations ?? [], tx);
        if (choix.ids.length === 0) throw new BadRequestException('Choisissez au moins une prestation.');
        for (const { id, nom } of choix.creees) {
          await this.notifications.enregistrer(
            { type: 'PRESTATION_CREE', ressourceId: String(id), libelle: nom },
            tx,
          );
        }
        return this.providerRepository.create({ ...input, conventionPath }, choix.ids, tx);
      },
      (r) => ({ type: 'PRESTATAIRE_CREE', ressourceId: String(r.id), libelle: r.nom }),
    );
  }
}
