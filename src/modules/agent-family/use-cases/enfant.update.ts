import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { EnfantRepository } from '../repositories/enfant.repository.js';
import { PersonneRepository } from '../../personne/repositories/personne.repository.js';
import { FileStorageService } from '../../../infrastructure/storage/file-storage.service.js';
import { omitNullish } from '../../../common/utils/omit-nullish.js';
import type { UpdatePartialEnfant } from '../types/enfant.types.js';
import { NotificationService, champsFournis } from '../../notification/notification.service.js';
import { verifierVersion } from '../../../common/concurrence/version.js';

/** Modification d'un enfant d'agent. */
@Injectable()
export class UpdateEnfantUseCase {
  constructor(
    private readonly prisma: PrismaService,
    private readonly personneRepository: PersonneRepository,
    private readonly enfantRepository: EnfantRepository,
    private readonly fileStorage: FileStorageService,
    private readonly notifications: NotificationService,
  ) {}

  /**
   * Modifie l'identité de l'enfant et enregistre la notification `FAMILLE_AGENT_MODIFIE`.
   * Ne fait rien si aucun champ n'est renseigné.
   *
   * @param id - Identifiant de l'enfant.
   * @param input - Champs d'identité à modifier.
   * @throws RecordNotFoundError si l'enfant n'existe pas.
   */
  async updatePartial(id: number, input: UpdatePartialEnfant, version?: Date): Promise<void> {
    const { personne } = input;
    if (!personne || Object.keys(omitNullish(personne)).length === 0) return;

    await this.prisma.$transaction(async (tx) => {
      await verifierVersion(tx, '"identifiant"."personnes"', 'id', id, version);
      await this.enfantRepository.findById(id, tx);
      await this.personneRepository.update(id, personne, tx);
      const modifie = await this.enfantRepository.findById(id, tx);
      await this.notifications.enregistrer(
        {
          type: 'FAMILLE_AGENT_MODIFIE',
          ressourceId: String(modifie.agentMatricule),
          libelle: `${modifie.nom} ${modifie.prenom} (enfant de l’agent ${modifie.agentMatricule})`,
          payload: { membre: 'enfant', membreId: id, champsModifies: champsFournis(personne) },
        },
        tx,
      );
    });
    this.notifications.publier();
  }

  /**
   * Remplace le chemin de la carte sociale, enregistre la notification
   * `FAMILLE_AGENT_MODIFIE`, puis supprime l'ancienne image.
   *
   * @throws RecordNotFoundError si l'enfant n'existe pas.
   */
  async updateCarteSociale(id: number, newCardPath: string): Promise<void> {
    const { carteSocialePath: oldPath, ...reste } =
      await this.enfantRepository.findById(id);

    await this.notifications.executerEtNotifier(
      (tx) => this.enfantRepository.updateCarteSociale(id, newCardPath, tx),
      () => ({
        type: 'FAMILLE_AGENT_MODIFIE',
        ressourceId: String(reste.agentMatricule),
        libelle: `${reste.nom} ${reste.prenom} (enfant de l’agent ${reste.agentMatricule})`,
        payload: { membre: 'enfant', membreId: id, champsModifies: ['carteSociale'] },
      }),
    );

    if (oldPath && oldPath !== newCardPath) {
      await this.fileStorage.deleteImage(oldPath);
    }
  }
}
