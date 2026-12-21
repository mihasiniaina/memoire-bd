import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditContextService } from '../../../infrastructure/audit/audit-context.service.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import type { DbClient } from '../../../infrastructure/prisma/db-client.type.js';
import { Sexe } from '../../personne/personne.types.js';
import type { ReadEnfant, CreateEnfant } from '../types/enfant.types.js';
import { prochainNumeroFamille } from './numero-famille.js';
import { HandlePrismaErrors } from '../../../common/decorators/handle-prisma-errors.decorator.js';

type EnfantWithFamilyPerson = Prisma.EnfantGetPayload<{
  include: { familleAgent: { include: { personne: true } } };
}>;

type CreatedEnfantWithFamily = Prisma.EnfantGetPayload<{
  include: { familleAgent: true };
}>;

type CreateEnfantRecord = Omit<CreateEnfant, 'personne'> & {
  id: number;
};

/**
 * Accès aux données de la table `enfant`. Le paramètre `tx` optionnel permet
 * d'exécuter chaque méthode dans une transaction en cours. Les erreurs Prisma
 * sont traduites par `@HandlePrismaErrors` (ex. `RecordNotFoundError` pour
 * les méthodes `findFirstOrThrow` et `update`).
 */
@Injectable()
@HandlePrismaErrors()
export class EnfantRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditContextService,
  ) {}

  /** Client de la transaction si fourni, sinon le client Prisma. */
  private client(tx?: DbClient): DbClient {
    return tx ?? this.prisma;
  }

  /** Aplatit l'enfant, son membre de famille et sa personne. */
  private toReadEnfant(enfant: EnfantWithFamilyPerson): ReadEnfant {
    const { familleAgent } = enfant;
    const { personne } = familleAgent;
    return {
      id: enfant.id,
      nom: personne.nom,
      prenom: personne.prenom,
      dateNaissance: personne.dateNaissance,
      sexe: Sexe[personne.sexe],
      numEnfant: enfant.numEnfant,
      agentMatricule: familleAgent.agentMatricule,
      carteSocialePath: familleAgent.carteSocialePath,
    };
  }

  /** Crée l'enfant et son membre de famille, numéroté au rang suivant dans la famille de l'agent. À appeler dans une transaction. */
  async create(
    enfant: CreateEnfantRecord,
    tx?: DbClient,
  ): Promise<CreatedEnfantWithFamily> {
    const { id, agentMatricule, carteSocialePath } = enfant;

    const client = this.client(tx);
    const numEnfant = await prochainNumeroFamille(client, 'enfant', agentMatricule);

    return client.enfant.create({
      data: {
        numEnfant,
        familleAgent: {
          create: {
            id,
            agentMatricule,
            carteSocialePath,
            ...this.audit.creation(),
          },
        },
      },
      include: {
        familleAgent: true,
      },
    });
  }

  /** Renvoie l'enfant avec sa personne. */
  async findById(id: number, tx?: DbClient): Promise<ReadEnfant> {
    const enfant = await this.client(tx).enfant.findFirstOrThrow({
      where: { id },
      include: { familleAgent: { include: { personne: true } } },
    });
    return this.toReadEnfant(enfant);
  }

  /** Remplace le chemin de la carte sociale, avec les champs d'audit de modification. */
  async updateCarteSociale(
    id: number,
    newCardPath: string,
    tx?: DbClient,
  ): Promise<void> {
    await this.client(tx).enfant.update({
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
}
