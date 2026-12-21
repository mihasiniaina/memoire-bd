import { Injectable } from '@nestjs/common';
import { FamilleAgentRepository } from '../repositories/agent-family.repository.js';
import type { ReadAgentFamily } from '../types/agent-family.types.js';

/** Lecture de la famille d'un agent. */
@Injectable()
export class ReadFamilleUseCase {
  constructor(private readonly familleRepository: FamilleAgentRepository) {}

  /** Liste les conjoints et enfants de l'agent. */
  async findByMatricule(agentMatricule: number): Promise<ReadAgentFamily[]> {
    return this.familleRepository.findByAgentMatricule(agentMatricule);
  }
}
