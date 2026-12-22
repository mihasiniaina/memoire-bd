import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import type { Agence } from '../../../generated/prisma/client.js';
import type { DbClient } from '../../../infrastructure/prisma/db-client.type.js';
import type {
  CreateAgence,
  ReadAgence,
  UpdateAgence,
} from '../types/agence.types.js';
import { HandlePrismaErrors } from '../../../common/decorators/handle-prisma-errors.decorator.js';
import { versionDe } from '../../../common/concurrence/version.js';

/**
 * Accès aux données de la table `agence`. Le paramètre `tx` optionnel permet
 * d'exécuter chaque méthode dans une transaction en cours. Les erreurs Prisma
 * sont traduites par `@HandlePrismaErrors` (ex. `RecordNotFoundError` pour
 * les méthodes `findFirstOrThrow` et `update`).
 */
@Injectable()
@HandlePrismaErrors({ exclude: ['toReadAgence'] })
export class AgenceRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Client de la transaction si fourni, sinon le client Prisma. */
  private client(tx?: DbClient): DbClient {
    return tx ?? this.prisma;
  }

  /** Convertit une agence Prisma vers le contrat de lecture. */
  private toReadAgence(agence: Agence): ReadAgence {
    return {
      codeAgence: agence.codeAgence,
      nomAgence: agence.nomAgence,
      version: versionDe(agence.updatedAt),
    };
  }

  /** Liste les agences, sans tri. */
  async findAll(tx?: DbClient): Promise<ReadAgence[]> {
    const agences = await this.client(tx).agence.findMany();
    return agences.map((agence) => this.toReadAgence(agence));
  }

  /** Renvoie l'agence par code, ou `null` si elle n'existe pas. */
  async findById(
    codeAgence: string,
    tx?: DbClient,
  ): Promise<ReadAgence | null> {
    const agence = await this.client(tx).agence.findFirst({
      where: { codeAgence },
    });
    return agence ? this.toReadAgence(agence) : null;
  }

  /** Crée l'agence. */
  async create(agence: CreateAgence, tx?: DbClient): Promise<ReadAgence> {
    const created = await this.client(tx).agence.create({ data: agence });
    return this.toReadAgence(created);
  }

  /** Met à jour l'agence. */
  async update(
    codeAgence: string,
    agence: UpdateAgence,
    tx?: DbClient,
  ): Promise<ReadAgence> {
    const updated = await this.client(tx).agence.update({
      where: { codeAgence },
      data: agence,
    });
    return this.toReadAgence(updated);
  }

  /** Supprime l'agence. */
  async delete(codeAgence: string, tx?: DbClient): Promise<void> {
    await this.client(tx).agence.delete({ where: { codeAgence } });
  }
}
