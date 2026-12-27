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

/**
 * Accès aux données de la table `agent`. Le paramètre `tx` optionnel permet
 * d'exécuter chaque méthode dans une transaction en cours. Les erreurs Prisma
 * sont traduites par `@HandlePrismaErrors` (ex. `RecordNotFoundError` pour
 * les méthodes `findFirstOrThrow` et `update`).
 */
@Injectable()
@HandlePrismaErrors()
export class AgentRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Client de la transaction si fourni, sinon le client Prisma. */
  private client(tx?: DbClient): DbClient {
    return tx ?? this.prisma;
  }

  /** Liste les agents filtrés avec leur personne et l'auteur de la création, triés par nom puis prénom. */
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

  /** Liste tous les agents, sans leur personne ni tri. */
  async findAll(tx?: DbClient): Promise<ReadAgent[]> {
    const agents = await this.client(tx).agent.findMany();
    return agents.map(mapAgentToRead);
  }

  /** Renvoie l'agent par son identifiant (celui de sa personne). */
  async findById(id: number, tx?: DbClient): Promise<ReadAgent> {
    const agent = await this.client(tx).agent.findFirstOrThrow({
      where: { id },
    });
    return mapAgentToRead(agent);
  }

  /** Agents dont le nom contient la valeur (insensible à la casse) ; liste vide si la valeur est vide. */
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

  /** Agents dont le prénom contient la valeur (insensible à la casse) ; liste vide si la valeur est vide. */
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

  /** Renvoie l'agent et sa personne par identifiant. */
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

  /** Renvoie l'agent par son matricule. */
  async findByMatricule(matricule: number, tx?: DbClient): Promise<ReadAgent> {
    const agent = await this.client(tx).agent.findFirstOrThrow({
      where: { matricule },
    });
    return mapAgentToRead(agent);
  }

  /** Renvoie l'agent et sa personne par matricule. */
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

  /** Liste tous les agents avec leur personne. */
  async findAllAgents(tx?: DbClient): Promise<ReadPersonneAgent[]> {
    return this.findManyWithPersonne({}, tx);
  }

  /** Liste les agents retraités avec leur personne. */
  async findAllRetiredAgents(tx?: DbClient): Promise<ReadPersonneAgent[]> {
    return this.findManyWithPersonne({ agentType: 'AGENT_RETRAITE' }, tx);
  }

  /** Liste les agents rattachés à une structure de type agence. */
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

  /** Liste les agents rattachés à une structure de type direction. */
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

  /** Liste les agents de l'agence donnée. */
  async findAgentsByAgencyCode(
    codeAgence: string,
    tx?: DbClient,
  ): Promise<ReadPersonneAgent[]> {
    return this.findManyWithPersonne(
      {
        structureID: codeAgence,
        structureOrganisationnelle: {
          is: { structureOrganisationnelleType: 'AGENCE', suppressionStatut: null },
        },
      },
      tx,
    );
  }

  /** Liste les agents de la direction donnée, filtrés par service si fourni. */
  async findAgentsWithPersonneByDirection(
    directionID: string,
    serviceID?: string | null,
    tx?: DbClient,
  ): Promise<ReadPersonneAgent[]> {
    return this.findManyWithPersonne(
      {
        structureID: directionID,
        structureOrganisationnelle: {
          is: { structureOrganisationnelleType: 'DIRECTION', suppressionStatut: null },
        },
        ...(serviceID != null && { serviceID }),
      },
      tx,
    );
  }

  /** Renvoie le chemin de la carte professionnelle de l'agent. */
  async findAgentCard(agentMatricule: number, tx?: DbClient): Promise<string> {
    const agent = await this.client(tx).agent.findFirstOrThrow({
      where: {
        matricule: agentMatricule,
      },
    });
    return agent.carteProfessionnellePath;
  }

  /** Crée l'agent ; son `id` est celui de la personne déjà créée. */
  async create(agent: CreateAgent, tx?: DbClient): Promise<ReadAgent> {
    const created = await this.client(tx).agent.create({ data: agent });
    return mapAgentToRead(created);
  }

  /** Met à jour les champs fournis (les valeurs null ou undefined sont ignorées, sauf `retirerService`). */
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
      updatedAt: agent.updatedAt,
    });

    const updated = await this.client(tx).agent.update({
      where: { id },
      data: { ...data, ...(agent.retirerService && { serviceID: null }) },
    });
    return mapAgentToRead(updated);
  }

  /** Passe l'agent en retraite et efface sa structure, son service et sa fonction. */
  /**
   * Passe l'agent en retraite s'il ne l'est pas déjà (condition évaluée dans le
   * même UPDATE : deux demandes simultanées ne passent pas toutes les deux).
   *
   * @returns `false` si l'agent était déjà retraité.
   */
  async retireAgent(id: number, tx?: DbClient): Promise<boolean> {
    const { count } = await this.client(tx).agent.updateMany({
      where: { id, agentType: { not: 'AGENT_RETRAITE' } },
      data: {
        agentType: 'AGENT_RETRAITE',
        structureID: null,
        serviceID: null,
        fonction: null,
      },
    });
    return count === 1;
  }

  /** Remplace le chemin de la carte professionnelle. */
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

  /**
   * Rattache à la structure tous les agents du service.
   *
   * @returns Le nombre d'agents mis à jour.
   */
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

  /** Supprime l'agent. */
  async delete(id: number, tx?: DbClient): Promise<void> {
    await this.client(tx).agent.delete({ where: { id } });
  }
}
