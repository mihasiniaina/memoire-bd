import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { ConjointRepository } from '../repositories/conjoint.repository.js';
import { PersonneRepository } from '../../personne/repositories/personne.repository.js';
import { FileStorageService } from '../../../infrastructure/storage/file-storage.service.js';
import { omitNullish } from '../../../common/utils/omit-nullish.js';
import type { UpdatePartialConjoint } from '../types/conjoint.types.js';
import { NotificationService, champsFournis } from '../../notification/notification.service.js';

@Injectable()
export class UpdateConjointUseCase {
  constructor(
    private readonly prisma: PrismaService,
    private readonly personneRepository: PersonneRepository,
    private readonly conjointRepository: ConjointRepository,
    private readonly fileStorage: FileStorageService,
    private readonly notifications: NotificationService,
  ) {}

  async updatePartial(id: number, input: UpdatePartialConjoint): Promise<void> {
    const { personne } = input;
    if (!personne || Object.keys(omitNullish(personne)).length === 0) return;

    await this.prisma.$transaction(async (tx) => {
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
