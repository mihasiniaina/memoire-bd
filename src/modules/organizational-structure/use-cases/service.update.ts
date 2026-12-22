import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { ServiceRepository } from '../repositories/service.repository.js';
import { AgentRepository } from '../../agent/repositories/agent.repository.js';
import type {
  UpdateServiceNomUseCaseInput,
  UpdateServiceCodeDirectionUseCaseInput,
} from '../types/use-case.structure-orga.types.js';
import { NotificationService } from '../../notification/notification.service.js';
import { verifierVersion } from '../../../common/concurrence/version.js';

/** Modification d'un service. */
@Injectable()
export class UpdateServiceUseCase {
  constructor(
    private readonly prisma: PrismaService,
    private readonly serviceRepository: ServiceRepository,
    private readonly agentRepository: AgentRepository,
    private readonly notifications: NotificationService,
  ) {}

  /**
   * Renomme le service et enregistre la notification `STRUCTURE_MODIFIE`.
   *
   * @throws RecordNotFoundError si le service n'existe pas.
   */
  async updateNom(input: UpdateServiceNomUseCaseInput, version?: Date): Promise<void> {
    await this.notifications.executerEtNotifier(
      async (tx) => {
        await verifierVersion(tx, '"personnel"."services"', 'code_service', input.codeService, version);
        return this.serviceRepository.update(input.codeService, { nom: input.nomService }, tx);
      },
      () => ({
        type: 'STRUCTURE_MODIFIE',
        ressourceId: input.codeService,
        libelle: `Service ${input.nomService}`,
        payload: { niveau: 'service', champsModifies: ['nom'] },
      }),
    );
  }

  /**
   * Rattache le service à une autre direction et y rattache aussi ses agents, dans une
   * transaction ; enregistre la notification `STRUCTURE_MODIFIE`.
   *
   * @throws RecordNotFoundError si le service n'existe pas.
   * @throws ForeignKeyError si la direction n'existe pas.
   */
  async updateCodeDirection(
    input: UpdateServiceCodeDirectionUseCaseInput,
    version?: Date,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await verifierVersion(tx, '"personnel"."services"', 'code_service', input.codeService, version);
      await this.serviceRepository.update(
        input.codeService,
        { codeDirection: input.codeDirection },
        tx,
      );
      await this.agentRepository.updateStructureByService(
        input.codeService,
        input.codeDirection,
        tx,
      );
      await this.notifications.enregistrer(
        {
          type: 'STRUCTURE_MODIFIE',
          ressourceId: input.codeService,
          libelle: `Service ${input.codeService}`,
          payload: { niveau: 'service', champsModifies: ['codeDirection'] },
        },
        tx,
      );
    });
    this.notifications.publier();
  }
}
