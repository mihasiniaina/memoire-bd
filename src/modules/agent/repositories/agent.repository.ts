import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import type { DbClient } from '../../../infrastructure/prisma/db-client.type.js';
import {
  type CreateAgent,
  type ReadAgent,
  type ReadPersonneAgent,
  type UpdatePartialAgent,
} from '../types/agent.types.js';
import { HandlePrismaErrors } from '../../../common/decorators/handle-prisma-errors.decorator.js';
import { omitNullish } from '../../../common/utils/omit-nullish.js';
import {
  mapAgentToRead,
  mapAgentWithPersonneToRead,
} from '../mappers/agent.mapper.js';

/** Personne et auteur de la création, pour la liste et le détail. */
const AVEC_PERSONNE = {
  personne: true,
  createdByUser: { select: { nom: true } },
} as const;

@Injectable()
@HandlePrismaErrors()
export class AgentRepository {
  constructor(private readonly prisma: PrismaService) {}

  private client(tx?: DbClient): DbClient {
    return tx ?? this.prisma;
  }

  private async findManyWithPersonne(
    where: Prisma.AgentWhereInput,
    tx?: DbClient,
  ): Promise<ReadPersonneAgent[]> {
    const agents = await this.client(tx).agent.findMany({
      where,
      include: AVEC_PERSONNE,
      orderBy: [{ personne: { nom: 'asc' } }, { personne: { prenom: 'asc' } }],
    });
    return agents.map(mapAgentWithPersonneToRead);
  }

  async findAll(tx?: DbClient): Promise<ReadAgent[]> {
    const agents = await this.client(tx).agent.findMany();
    return agents.map(mapAgentToRead);
  }

  async findById(id: number, tx?: DbClient): Promise<ReadAgent> {
    const agent = await this.client(tx).agent.findFirstOrThrow({
      where: { id },
    });
    return mapAgentToRead(agent);
  }

  async findByLastNameWithPersonne(
    lastName: string,
    tx?: DbClient,
  ): Promise<ReadPersonneAgent[]> {
    const value = lastName.trim();
    if (!value) return [];

    return this.findManyWithPersonne(
      { personne: { nom: { contains: value, mode: 'insensitive' } } },
      tx,
    );
  }

  async findByFirstNameWithPersonne(
    firstName: string,
    tx?: DbClient,
  ): Promise<ReadPersonneAgent[]> {
    const value = firstName.trim();
    if (!value) return [];

    return this.findManyWithPersonne(
      { personne: { prenom: { contains: value, mode: 'insensitive' } } },
      tx,
    );
  }

  async findByIdWithPersonne(
    id: number,
    tx?: DbClient,
  ): Promise<ReadPersonneAgent> {
    const agent = await this.client(tx).agent.findFirstOrThrow({
      where: { id },
      include: AVEC_PERSONNE,
    });
    return mapAgentWithPersonneToRead(agent);
  }

  async findByMatricule(matricule: number, tx?: DbClient): Promise<ReadAgent> {
    const agent = await this.client(tx).agent.findFirstOrThrow({
      where: { matricule },
    });
    return mapAgentToRead(agent);
  }

  async findByMatriculeWithPersonne(
    matricule: number,
    tx?: DbClient,
  ): Promise<ReadPersonneAgent> {
    const agent = await this.client(tx).agent.findFirstOrThrow({
      where: { matricule },
      include: AVEC_PERSONNE,
    });
    return mapAgentWithPersonneToRead(agent);
  }

  async findAllAgents(tx?: DbClient): Promise<ReadPersonneAgent[]> {
    return this.findManyWithPersonne({}, tx);
  }

  async findAllRetiredAgents(tx?: DbClient): Promise<ReadPersonneAgent[]> {
    return this.findManyWithPersonne({ agentType: 'AGENT_RETRAITE' }, tx);
  }

  async findAllAgencyAgents(tx?: DbClient): Promise<ReadPersonneAgent[]> {
    return this.findManyWithPersonne(
      {
        structureOrganisationnelle: {
          is: { structureOrganisationnelleType: 'AGENCE' },
        },
      },
      tx,
    );
  }

  async findAllDirectionAgents(tx?: DbClient): Promise<ReadPersonneAgent[]> {
    return this.findManyWithPersonne(
      {
        structureOrganisationnelle: {
          is: { structureOrganisationnelleType: 'DIRECTION' },
        },
      },
      tx,
    );
  }

  async findAgentsByAgencyCode(
    codeAgence: string,
    tx?: DbClient,
  ): Promise<ReadPersonneAgent[]> {
    return this.findManyWithPersonne(
      {
        structureID: codeAgence,
        structureOrganisationnelle: {
          is: { structureOrganisationnelleType: 'AGENCE' },
        },
      },
      tx,
    );
  }

  async findAgentsWithPersonneByDirection(
    directionID: string,
    serviceID?: string | null,
    tx?: DbClient,
  ): Promise<ReadPersonneAgent[]> {
    return this.findManyWithPersonne(
      {
        structureID: directionID,
        structureOrganisationnelle: {
          is: { structureOrganisationnelleType: 'DIRECTION' },
        },
        ...(serviceID != null && { serviceID }),
      },
      tx,
    );
  }

  async findAgentCard(agentMatricule: number, tx?: DbClient): Promise<string> {
    const agent = await this.client(tx).agent.findFirstOrThrow({
      where: {
        matricule: agentMatricule,
      },
    });
    return agent.carteProfessionnellePath;
  }

  async create(agent: CreateAgent, tx?: DbClient): Promise<ReadAgent> {
    const created = await this.client(tx).agent.create({ data: agent });
    return mapAgentToRead(created);
  }

  async updatePartial(
    id: number,
    agent: UpdatePartialAgent,
    tx?: DbClient,
  ): Promise<ReadAgent> {
    const structureID = agent.structureID;

    const data = omitNullish({
      observationMatricule: agent.observationMatricule,
      dateEntree: agent.dateEntree,
      statutPEC: agent.statutPEC,
      agentType: agent.agentType,
      structureID,
      serviceID: agent.codeService,
      fonction: agent.fonction,
      categorieID: agent.categorieID,
    });

    const updated = await this.client(tx).agent.update({
      where: { id },
      data,
    });
    return mapAgentToRead(updated);
  }

  async retireAgent(id: number, tx?: DbClient): Promise<ReadAgent> {
    const updated = await this.client(tx).agent.update({
      where: { id },
      data: {
        agentType: 'AGENT_RETRAITE',
        structureID: null,
        serviceID: null,
        fonction: null,
      },
    });
    return mapAgentToRead(updated);
  }

  async updateProfCard(
    id: number,
    newCardPath: string,
    tx?: DbClient,
  ): Promise<ReadAgent> {
    const updated = await this.client(tx).agent.update({
      where: { id },
      data: { carteProfessionnellePath: newCardPath },
    });
    return mapAgentToRead(updated);
  }

  async updateStructureByService(
    serviceID: string,
    structureID: string,
    tx?: DbClient,
  ): Promise<number> {
    const result = await this.client(tx).agent.updateMany({
      where: { serviceID },
      data: { structureID },
    });
    return result.count;
  }

  async delete(id: number, tx?: DbClient): Promise<void> {
    await this.client(tx).agent.delete({ where: { id } });
  }
}
