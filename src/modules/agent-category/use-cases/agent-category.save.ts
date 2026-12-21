import { Injectable } from '@nestjs/common';
import { AgentCategoryRepository } from '../repositories/agent-category.repository.js';
import type {
  CreateAgentCategory,
  ReadAgentCategory,
} from '../types/agent-category.types.js';
import { NotificationService } from '../../notification/notification.service.js';

/** Création d'une catégorie d'agent. */
@Injectable()
export class SaveAgentCategoryUseCase {
  constructor(
    private readonly agentCategoryRepository: AgentCategoryRepository,
    private readonly notifications: NotificationService,
  ) {}

  /**
   * Crée la catégorie et enregistre la notification `CATEGORIE_AGENT_CREE`.
   *
   * @throws UniqueConstraintError si le code existe déjà.
   */
  async execute(input: CreateAgentCategory): Promise<ReadAgentCategory> {
    return this.notifications.executerEtNotifier(
      (tx) => this.agentCategoryRepository.create(input, tx),
      (r) => ({ type: 'CATEGORIE_AGENT_CREE', ressourceId: String(r.id), libelle: r.codeCategory }),
    );
  }
}
