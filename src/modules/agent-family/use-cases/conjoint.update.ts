import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { ConjointRepository } from '../repositories/conjoint.repository.js';
import { PersonneRepository } from '../../personne/repositories/personne.repository.js';
import { FileStorageService } from '../../../infrastructure/storage/file-storage.service.js';
import { omitNullish } from '../../../common/utils/omit-nullish.js';
import type { UpdatePartialConjoint } from '../types/conjoint.types.js';
import { NotificationService, champsFournis } from '../../notification/notification.service.js';
import { verifierVersion } from '../../../common/concurrence/version.js';

/** Modification d'un conjoint d'agent. */
@Injectable()
export class UpdateConjointUseCase {
  constructor(
    private readonly prisma: PrismaService,
    private readonly personneRepository: PersonneRepository,
    private readonly conjointRepository: ConjointRepository,
    private readonly fileStorage: FileStorageService,
    private readonly notifications: NotificationService,
  ) {}

  /**
   * Modifie l'identité du conjoint et enregistre la notification `FAMILLE_AGENT_MODIFIE`.
   * Ne fait rien si aucun champ n'est renseigné.
   *
   * @param id - Identifiant du conjoint.
   * @param input - Champs d'identité à modifier.
   * @throws RecordNotFoundError si le conjoint n'existe pas.
   */
  async updatePartial(id: number, input: UpdatePartialConjoint, version?: Date): Promise<void> {
    const { personne } = input;
    if (!personne || Object.keys(omitNullish(personne)).length === 0) return;

    await this.prisma.$transaction(async (tx) => {
      await verifierVersion(tx, '"identifiant"."personnes"', 'id', id, version);
      await this.conjointRepository.findById(id, tx);
      await this.personneRepository.update(id, personne, tx);
      const modifie = await this.conjointRepository.findById(id, tx);
      await this.notifications.enregistrer(
        {
          type: 'FAMILLE_AGENT_MODIFIE',
          ressourceId: String(modifie.agentMatricule),
          libelle: `${modifie.nom} ${modifie.prenom} (conjoint de l’agent ${modifie.agentMatricule})`,
          payload: { membre: 'conjoint', membreId: id, champsModifies: champsFournis(personne) },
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
   * @throws RecordNotFoundError si le conjoint n'existe pas.
   */
  async updateCarteSociale(id: number, newCardPath: string): Promise<void> {
    const { carteSocialePath: oldPath, ...reste } =
      await this.conjointRepository.findById(id);

    await this.notifications.executerEtNotifier(
      (tx) => this.conjointRepository.updateCarteSociale(id, newCardPath, tx),
      () => ({
        type: 'FAMILLE_AGENT_MODIFIE',
        ressourceId: String(reste.agentMatricule),
        libelle: `${reste.nom} ${reste.prenom} (conjoint de l’agent ${reste.agentMatricule})`,
        payload: { membre: 'conjoint', membreId: id, champsModifies: ['carteSociale'] },
      }),
    );

    if (oldPath && oldPath !== newCardPath) {
      await this.fileStorage.deleteImage(oldPath);
    }
  }
}
