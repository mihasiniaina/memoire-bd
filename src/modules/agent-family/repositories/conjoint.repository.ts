import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditContextService } from '../../../infrastructure/audit/audit-context.service.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import type { DbClient } from '../../../infrastructure/prisma/db-client.type.js';
import { Sexe } from '../../personne/personne.types.js';
import type { ReadConjoint, CreateConjoint } from '../types/conjoint.types.js';
import { prochainNumeroFamille } from './numero-famille.js';
import { HandlePrismaErrors } from '../../../common/decorators/handle-prisma-errors.decorator.js';

type ConjointWithFamilyPerson = Prisma.ConjointGetPayload<{
  include: { familleAgent: { include: { personne: true } } };
}>;

type CreatedConjointWithFamily = Prisma.ConjointGetPayload<{
  include: { familleAgent: true };
}>;

type CreateConjointRecord = Omit<CreateConjoint, 'personne'> & {
  id: number;
};

/**
 * Accès aux données de la table `conjoint`. Le paramètre `tx` optionnel permet
 * d'exécuter chaque méthode dans une transaction en cours. Les erreurs Prisma
 * sont traduites par `@HandlePrismaErrors` (ex. `RecordNotFoundError` pour
 * les méthodes `findFirstOrThrow` et `update`).
 */
@Injectable()
@HandlePrismaErrors()
export class ConjointRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditContextService,
  ) {}

  /** Client de la transaction si fourni, sinon le client Prisma. */
  private client(tx?: DbClient): DbClient {
    return tx ?? this.prisma;
  }

  /** Aplatit le conjoint, son membre de famille et sa personne. */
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

  /** Crée le conjoint et son membre de famille, numéroté au rang suivant dans la famille de l'agent. À appeler dans une transaction. */
  async create(
    conjoint: CreateConjointRecord,
    tx?: DbClient,
  ): Promise<CreatedConjointWithFamily> {
    const { id, agentMatricule, carteSocialePath } = conjoint;

    const client = this.client(tx);
    const numConjoint = await prochainNumeroFamille(client, 'conjoint', agentMatricule);

    return client.conjoint.create({
      data: {
        numConjoint,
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

  /** Remplace le chemin de la carte sociale, avec les champs d'audit de modification. */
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

  /** Renvoie le conjoint avec sa personne. */
  async findById(id: number, tx?: DbClient): Promise<ReadConjoint> {
    const conjoint = await this.client(tx).conjoint.findFirstOrThrow({
      where: { id },
      include: { familleAgent: { include: { personne: true } } },
    });
    return this.toReadConjoint(conjoint);
  }
}
