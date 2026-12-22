import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import type { Direction, Prisma } from '../../../generated/prisma/client.js';
import type { DbClient } from '../../../infrastructure/prisma/db-client.type.js';
import type {
  CreateDirection,
  ReadDirection,
  ReadDirectionWithServices,
  UpdateDirection,
} from '../types/direction.types.js';
import { HandlePrismaErrors } from '../../../common/decorators/handle-prisma-errors.decorator.js';
import { versionDe } from '../../../common/concurrence/version.js';

type DirectionWithServices = Prisma.DirectionGetPayload<{
  include: { services: true };
}>;

/**
 * Accès aux données de la table `direction`. Le paramètre `tx` optionnel permet
 * d'exécuter chaque méthode dans une transaction en cours. Les erreurs Prisma
 * sont traduites par `@HandlePrismaErrors` (ex. `RecordNotFoundError` pour
 * les méthodes `findFirstOrThrow` et `update`).
 */
@Injectable()
@HandlePrismaErrors({
  exclude: ['toReadDirection', 'toReadDirectionWithServices'],
})
export class DirectionRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Client de la transaction si fourni, sinon le client Prisma. */
  private client(tx?: DbClient): DbClient {
    return tx ?? this.prisma;
  }

  /** Convertit une direction Prisma vers le contrat de lecture. */
  private toReadDirection(direction: Direction): ReadDirection {
    return {
      codeDirection: direction.codeDirection,
      nom: direction.nom,
      version: versionDe(direction.updatedAt),
    };
  }

  /** Convertit une direction et ses services vers le contrat de lecture. */
  private toReadDirectionWithServices(
    direction: DirectionWithServices,
  ): ReadDirectionWithServices {
    return {
      ...this.toReadDirection(direction),
      services: direction.services.map((service) => ({
        codeService: service.codeService,
        nom: service.nom,
        codeDirection: service.codeDirection,
        version: versionDe(service.updatedAt),
      })),
    };
  }

  /** Liste les directions triées par nom. */
  async findAll(tx?: DbClient): Promise<ReadDirection[]> {
    const directions = await this.client(tx).direction.findMany({
      orderBy: { nom: 'asc' },
    });
    return directions.map((direction) => this.toReadDirection(direction));
  }

  /** Renvoie la direction par code. */
  async findById(codeDirection: string, tx?: DbClient): Promise<ReadDirection> {
    const direction = await this.client(tx).direction.findFirstOrThrow({
      where: { codeDirection },
    });
    return this.toReadDirection(direction);
  }

  /** Renvoie la direction par code avec ses services triés par nom. */
  async findByIdWithServices(
    codeDirection: string,
    tx?: DbClient,
  ): Promise<ReadDirectionWithServices> {
    const direction = await this.client(tx).direction.findFirstOrThrow({
      where: { codeDirection },
      include: { services: { orderBy: { nom: 'asc' } } },
    });
    return this.toReadDirectionWithServices(direction);
  }

  /** Liste les directions triées par nom avec leurs services triés par nom. */
  async findAllWithServices(
    tx?: DbClient,
  ): Promise<ReadDirectionWithServices[]> {
    const directions = await this.client(tx).direction.findMany({
      include: { services: { orderBy: { nom: 'asc' } } },
      orderBy: { nom: 'asc' },
    });
    return directions.map((direction) =>
      this.toReadDirectionWithServices(direction),
    );
  }

  /** Crée la direction. */
  async create(
    direction: CreateDirection,
    tx?: DbClient,
  ): Promise<ReadDirection> {
    const created = await this.client(tx).direction.create({
      data: direction,
    });
    return this.toReadDirection(created);
  }

  /** Met à jour la direction. */
  async update(
    codeDirection: string,
    direction: UpdateDirection,
    tx?: DbClient,
  ): Promise<ReadDirection> {
    const updated = await this.client(tx).direction.update({
      where: { codeDirection },
      data: direction,
    });
    return this.toReadDirection(updated);
  }

  /** Supprime la direction. */
  async delete(codeDirection: string, tx?: DbClient): Promise<void> {
    await this.client(tx).direction.delete({ where: { codeDirection } });
  }
}
