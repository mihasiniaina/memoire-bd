import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditContextService } from '../../../infrastructure/audit/audit-context.service.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import type { DbClient } from '../../../infrastructure/prisma/db-client.type.js';
import { Sexe } from '../../personne/personne.types.js';
import type { ReadConjoint, CreateConjoint } from '../types/conjoint.types.js';
import { HandlePrismaErrors } from '../../../common/decorators/handle-prisma-errors.decorator.js';
import { SuppressionStatut } from '../../../generated/prisma/enums.js';

type ConjointWithFamilyPerson = Prisma.ConjointGetPayload<{
  include: { familleAgent: { include: { personne: true } } };
}>;

type CreatedConjointWithFamily = Prisma.ConjointGetPayload<{
  include: { familleAgent: true };
}>;

type CreateConjointRecord = Omit<CreateConjoint, 'personne'> & {
  id: number;
};

@Injectable()
@HandlePrismaErrors()
export class ConjointRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditContextService,
  ) {}

  private client(tx?: DbClient): DbClient {
    return tx ?? this.prisma;
  }

  private toReadConjoint(conjoint: ConjointWithFamilyPerson): ReadConjoint {
    const { familleAgent } = conjoint;
    const { personne } = familleAgent;
    return {
      id: conjoint.id,
      nom: personne.nom,
      prenom: personne.prenom,
      dateNaissance: personne.dateNaissance,
      sexe: Sexe[personne.sexe],
      numConjoint: conjoint.numConjoint,
      agentMatricule: familleAgent.agentMatricule,
      carteSocialePath: familleAgent.carteSocialePath,
    };
  }

  async findDeletionRequests(tx?: DbClient): Promise<ReadConjoint[]> {
    const conjoints = await this.client(tx).conjoint.findMany({
      where: { suppressionStatut: SuppressionStatut.EN_ATTENTE },
      include: { familleAgent: { include: { personne: true } } },
      orderBy: { numConjoint: 'asc' },
    });
    return conjoints.map((conjoint) => this.toReadConjoint(conjoint));
  }

  async create(
    conjoint: CreateConjointRecord,
    tx?: DbClient,
  ): Promise<CreatedConjointWithFamily> {
    const { id, agentMatricule, carteSocialePath } = conjoint;

    return this.client(tx).conjoint.create({
      data: {
        familleAgent: {
          create: {
            id,
            agentMatricule,
            carteSocialePath,
            ...this.audit.creation(),
          },
        },
      },
      include: { familleAgent: true },
    });
  }

  async updateCarteSociale(
    id: number,
    newCardPath: string,
    tx?: DbClient,
  ): Promise<void> {
    await this.client(tx).conjoint.update({
      where: { id },
      data: {
        familleAgent: {
          update: {
            carteSocialePath: newCardPath,
            ...this.audit.modification(),
          },
        },
      },
    });
  }

  async findById(id: number, tx?: DbClient): Promise<ReadConjoint> {
    const conjoint = await this.client(tx).conjoint.findFirstOrThrow({
      where: { id },
      include: { familleAgent: { include: { personne: true } } },
    });
    return this.toReadConjoint(conjoint);
  }
}
