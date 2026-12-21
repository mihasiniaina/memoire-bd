import { Injectable } from '@nestjs/common';
import { AgentCategoryRepository } from '../repositories/agent-category.repository.js';
import type { ReadAgentCategory } from '../types/agent-category.types.js';

/** Lecture des catégories d'agent. */
@Injectable()
export class ReadAgentCategoryUseCase {
  constructor(
    private readonly agentCategoryRepository: AgentCategoryRepository,
  ) {}

  /** Liste les catégories triées par code. */
  async findAll(): Promise<ReadAgentCategory[]> {
    return this.agentCategoryRepository.findAll();
  }

  /**
   * Renvoie une catégorie.
   *
   * @throws RecordNotFoundError si la catégorie n'existe pas.
   */
  async findById(id: number): Promise<ReadAgentCategory> {
    return this.agentCategoryRepository.findById(id);
  }
}
