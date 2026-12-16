import { Injectable } from '@nestjs/common';
import { AgentCategoryRepository } from '../repositories/agent-category.repository.js';
import type {
  ReadAgentCategory,
  UpdatePartialAgentCategory,
} from '../types/agent-category.types.js';
import { NotificationService, champsFournis } from '../../notification/notification.service.js';

@Injectable()
export class UpdateAgentCategoryUseCase {
  constructor(
    private readonly agentCategoryRepository: AgentCategoryRepository,
    private readonly notifications: NotificationService,
  ) {}

  async updatePartial(
    id: number,
    input: UpdatePartialAgentCategory,
  ): Promise<ReadAgentCategory> {
    if (input.codeCategory == null) {
      return this.agentCategoryRepository.findById(id);
    }
    return this.notifications.executerEtNotifier(
      (tx) => this.agentCategoryRepository.updatePartial(id, input, tx),
      (r) => ({
        type: 'CATEGORIE_AGENT_MODIFIE',
        ressourceId: String(r.id),
        libelle: r.codeCategory,
        payload: { champsModifies: champsFournis(input) },
      }),
    );
  }
}
