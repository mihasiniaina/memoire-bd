import { Injectable } from '@nestjs/common';
import { AgentCategoryRepository } from '../repositories/agent-category.repository.js';
import type {
  ReadAgentCategory,
  UpdatePartialAgentCategory,
} from '../types/agent-category.types.js';
import { NotificationService, champsFournis } from '../../notification/notification.service.js';
import { verifierVersion } from '../../../common/concurrence/version.js';

/** Modification d'une catégorie d'agent. */
@Injectable()
export class UpdateAgentCategoryUseCase {
  constructor(
    private readonly agentCategoryRepository: AgentCategoryRepository,
    private readonly notifications: NotificationService,
  ) {}

  /**
   * Modifie le code de la catégorie et enregistre la notification
   * `CATEGORIE_AGENT_MODIFIE`. Sans nouveau code, renvoie la catégorie inchangée.
   *
   * @param id - Identifiant de la catégorie.
   * @param input - Nouveau code.
   * @throws RecordNotFoundError si la catégorie n'existe pas.
   */
  async updatePartial(
    id: number,
    input: UpdatePartialAgentCategory,
    version?: Date,
  ): Promise<ReadAgentCategory> {
    if (input.codeCategory == null) {
      return this.agentCategoryRepository.findById(id);
    }
    return this.notifications.executerEtNotifier(
      async (tx) => {
        await verifierVersion(tx, '"personnel"."categories_agents"', 'id', id, version);
        return this.agentCategoryRepository.updatePartial(id, input, tx);
      },
      (r) => ({
        type: 'CATEGORIE_AGENT_MODIFIE',
        ressourceId: String(r.id),
        libelle: r.codeCategory,
        payload: { champsModifies: champsFournis(input) },
      }),
    );
  }
}
