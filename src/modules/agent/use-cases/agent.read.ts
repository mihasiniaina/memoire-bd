import { Injectable } from '@nestjs/common';
import { AgentRepository } from '../repositories/agent.repository.js';
import { AgentType } from '../types/agent.types.js';
import type {
  AgentReadResult,
  FilterOptions,
} from '../types/use-case.agent.types.js';
import { BackOfficeFrontOffice } from '../types/agent.enum.types.js';
import { StructureOrganisationnelleRepository } from '../../organizational-structure/repositories/structure-orga.repository.js';

type PersonneAgent = Awaited<
  ReturnType<AgentRepository['findAllAgents']>
>[number];

/** Lecture des agents, enrichis de leur catégorie (agence, direction, retraite). */
@Injectable()
export class ReadAgentUseCase {
  constructor(
    private readonly agentRepository: AgentRepository,
    private readonly structureRepository: StructureOrganisationnelleRepository,
  ) {}

  /** Exécute la requête puis convertit chaque résultat au format du cas d'usage. */
  private async fetch(
    query: () => Promise<PersonneAgent[]>,
  ): Promise<AgentReadResult[]> {
    const agents = await query();
    return Promise.all(agents.map((a) => this.toUseCaseType(a)));
  }

  /** Aplatit personne et agent, et calcule la catégorie à partir de la structure. */
  private async toUseCaseType({
    agent,
    id: _p,
    ...personne
  }: PersonneAgent): Promise<AgentReadResult> {
    const { structureID, id: _a, agentType, ...resteAgent } = agent;
    const structure =
      structureID && agentType !== AgentType.AGENT_RETRAITE
        ? await this.structureRepository.findById(structureID)
        : null;

    return {
      ...personne,
      ...resteAgent,
      structureID,
      backOfficeFrontOffice: this.resolveBackOffice(agentType, structure),
    };
  }

  /** Catégorie de l'agent : retraite, sinon agence ou direction selon la structure (agence par défaut). */
  private resolveBackOffice(
    agentType: AgentType,
    structure: Awaited<
      ReturnType<StructureOrganisationnelleRepository['findById']>
    > | null,
  ): BackOfficeFrontOffice {
    if (agentType === AgentType.AGENT_RETRAITE) {
      return BackOfficeFrontOffice.RETRAITE;
    }
    if (structure?.nomAgence) return BackOfficeFrontOffice.AGENCE;
    if (structure?.nomDirection) return BackOfficeFrontOffice.DIRECTION;
    return BackOfficeFrontOffice.AGENCE;
  }

  /** Liste tous les agents. */
  findAll(): Promise<AgentReadResult[]> {
    return this.fetch(() => this.agentRepository.findAllAgents());
  }

  /**
   * Renvoie un agent par son matricule.
   *
   * @throws RecordNotFoundError si le matricule n'existe pas.
   */
  async findByMatricule(matricule: number): Promise<AgentReadResult> {
    const agent =
      await this.agentRepository.findByMatriculeWithPersonne(matricule);
    return this.toUseCaseType(agent);
  }

  /**
   * Applique le premier filtre renseigné, dans cet ordre : catégorie, code d'agence,
   * code de direction (avec service facultatif). Sans filtre, renvoie tous les agents.
   *
   * @param params - Filtres de recherche.
   */
  findByFilter(params: FilterOptions): Promise<AgentReadResult[]> {
    const { backOfficeFrontOffice, codeAgence, codeDirection, codeService } =
      params;

    if (backOfficeFrontOffice === BackOfficeFrontOffice.RETRAITE) {
      return this.fetch(() => this.agentRepository.findAllRetiredAgents());
    }
    if (backOfficeFrontOffice === BackOfficeFrontOffice.AGENCE) {
      return this.fetch(() => this.agentRepository.findAllAgencyAgents());
    }
    if (backOfficeFrontOffice === BackOfficeFrontOffice.DIRECTION) {
      return this.fetch(() => this.agentRepository.findAllDirectionAgents());
    }
    if (codeAgence != null) {
      return this.fetch(() =>
        this.agentRepository.findAgentsByAgencyCode(codeAgence),
      );
    }
    if (codeDirection != null) {
      return this.fetch(() =>
        this.agentRepository.findAgentsWithPersonneByDirection(
          codeDirection,
          codeService,
        ),
      );
    }
    return this.findAll();
  }

  /** Recherche les agents par nom (contient, insensible à la casse). */
  findByLastName(lastName: string): Promise<AgentReadResult[]> {
    return this.fetch(() =>
      this.agentRepository.findByLastNameWithPersonne(lastName),
    );
  }

  /** Recherche les agents par prénom (contient, insensible à la casse). */
  findByFirstName(firstName: string): Promise<AgentReadResult[]> {
    return this.fetch(() =>
      this.agentRepository.findByFirstNameWithPersonne(firstName),
    );
  }
}
