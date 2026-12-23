import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import type { DbClient } from '../../../infrastructure/prisma/db-client.type.js';
import type { ReadAgentFamily } from '../types/agent-family.types.js';
import { HandlePrismaErrors } from '../../../common/decorators/handle-prisma-errors.decorator.js';
import { Sexe } from '../../personne/personne.types.js';
import { versionDe } from '../../../common/concurrence/version.js';

const FAMILLE_AGENT_INCLUDE = {
  personne: true,
  conjoint: true,
  enfant: true,
} satisfies Prisma.FamilleAgentInclude;

type ReadAgentFamilyRecord = Prisma.FamilleAgentGetPayload<{
  include: typeof FAMILLE_AGENT_INCLUDE;
}>;

/**
 * Accès aux données de la table `famille_agent`. Le paramètre `tx` optionnel permet
 * d'exécuter chaque méthode dans une transaction en cours. Les erreurs Prisma
 * sont traduites par `@HandlePrismaErrors` (ex. `RecordNotFoundError` pour
 * les méthodes `findFirstOrThrow` et `update`).
 */
@Injectable()
@HandlePrismaErrors({ exclude: ['toReadAgentFamily'] })
export class FamilleAgentRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Client de la transaction si fourni, sinon le client Prisma. */
  private client(tx?: DbClient): DbClient {
    return tx ?? this.prisma;
  }

  /** Aplatit un membre de famille, sa personne et son numéro de conjoint ou d'enfant. */
  private toReadAgentFamily(
    agentFamily: ReadAgentFamilyRecord,
  ): ReadAgentFamily {
    const family: ReadAgentFamily = {
      id: agentFamily.id,
      version: versionDe(agentFamily.personne.updatedAt),
      nom: agentFamily.personne.nom,
      prenom: agentFamily.personne.prenom,
      dateNaissance: agentFamily.personne.dateNaissance,
      sexe: Sexe[agentFamily.personne.sexe],
      numConjoint: agentFamily.conjoint?.numConjoint ?? null,
      numEnfant: agentFamily.enfant?.numEnfant ?? null,
      carteSocialePath: agentFamily.carteSocialePath,
      agentMatricule: agentFamily.agentMatricule,
    };
    return family;
  }

  /** Liste les membres de la famille de l'agent avec leur personne. */
  async findByAgentMatricule(
    agentMatricule: number,
    tx?: DbClient,
  ): Promise<ReadAgentFamily[]> {
    const agentFamilies = await this.client(tx).familleAgent.findMany({
      where: { agentMatricule },
      include: FAMILLE_AGENT_INCLUDE,
    });
    return agentFamilies.map((agentFamily) => {
      return this.toReadAgentFamily(agentFamily);
    });
  }

  /** Renvoie le chemin de la carte sociale du membre. */
  async findCardById(id: number, tx?: DbClient): Promise<string> {
    const AgentFamily = await this.client(tx).familleAgent.findFirstOrThrow({
      where: {
        id,
      },
    });
    return AgentFamily.carteSocialePath;
  }
}
