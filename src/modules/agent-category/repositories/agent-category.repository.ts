import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import type { CategorieAgent } from '../../../generated/prisma/client.js';
import type { DbClient } from '../../../infrastructure/prisma/db-client.type.js';
import type {
  CreateAgentCategory,
  ReadAgentCategory,
  UpdatePartialAgentCategory,
} from '../types/agent-category.types.js';
import { HandlePrismaErrors } from '../../../common/decorators/handle-prisma-errors.decorator.js';
import { versionDe } from '../../../common/concurrence/version.js';

/**
 * Accès aux données de la table `categorie_agent`. Le paramètre `tx` optionnel permet
 * d'exécuter chaque méthode dans une transaction en cours. Les erreurs Prisma
 * sont traduites par `@HandlePrismaErrors` (ex. `RecordNotFoundError` pour
 * les méthodes `findFirstOrThrow` et `update`).
 */
@Injectable()
@HandlePrismaErrors({ exclude: ['toReadAgentCategory'] })
export class AgentCategoryRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Client de la transaction si fourni, sinon le client Prisma. */
  private client(tx?: DbClient): DbClient {
    return tx ?? this.prisma;
  }

  /** Convertit une catégorie Prisma vers le contrat de lecture. */
  private toReadAgentCategory(category: CategorieAgent): ReadAgentCategory {
    return { id: category.id, codeCategory: category.codeCategory, version: versionDe(category.updatedAt) };
  }

  /** Liste les catégories triées par code. */
  async findAll(tx?: DbClient): Promise<ReadAgentCategory[]> {
    const categories = await this.client(tx).categorieAgent.findMany({
      orderBy: { codeCategory: 'asc' },
    });
    return categories.map((c) => this.toReadAgentCategory(c));
  }

  /** Renvoie la catégorie par identifiant. */
  async findById(id: number, tx?: DbClient): Promise<ReadAgentCategory> {
    const category = await this.client(tx).categorieAgent.findFirstOrThrow({
      where: { id },
    });
    return this.toReadAgentCategory(category);
  }

  /** Crée la catégorie. */
  async create(
    category: CreateAgentCategory,
    tx?: DbClient,
  ): Promise<ReadAgentCategory> {
    const created = await this.client(tx).categorieAgent.create({
      data: { codeCategory: category.codeCategory },
    });
    return this.toReadAgentCategory(created);
  }

  /** Met à jour le code s'il est fourni. */
  async updatePartial(
    id: number,
    category: UpdatePartialAgentCategory,
    tx?: DbClient,
  ): Promise<ReadAgentCategory> {
    const updated = await this.client(tx).categorieAgent.update({
      where: { id },
      data: { codeCategory: category.codeCategory ?? undefined },
    });
    return this.toReadAgentCategory(updated);
  }

  /** Renvoie les matricules des agents de la catégorie. */
  async findAgentMatricules(id: number, tx?: DbClient): Promise<number[]> {
    const category = await this.client(tx).categorieAgent.findFirstOrThrow({
      where: { id },
      select: { agents: { select: { matricule: true } } },
    });
    return category.agents.map(({ matricule }) => matricule);
  }
}
