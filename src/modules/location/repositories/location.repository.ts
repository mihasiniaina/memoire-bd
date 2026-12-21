import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import type { Lieu } from '../../../generated/prisma/client.js';
import type { DbClient } from '../../../infrastructure/prisma/db-client.type.js';
import type {
  CreateLieu,
  ReadLieu,
  UpdatePartialLieu,
} from '../types/location.types.js';
import { HandlePrismaErrors } from '../../../common/decorators/handle-prisma-errors.decorator.js';

/**
 * Accès aux données de la table `lieu`. Le paramètre `tx` optionnel permet
 * d'exécuter chaque méthode dans une transaction en cours. Les erreurs Prisma
 * sont traduites par `@HandlePrismaErrors` (ex. `RecordNotFoundError` pour
 * les méthodes `findFirstOrThrow` et `update`).
 */
@Injectable()
@HandlePrismaErrors({ exclude: ['toReadLieu'] })
export class LocationRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Client de la transaction si fourni, sinon le client Prisma. */
  private client(tx?: DbClient): DbClient {
    return tx ?? this.prisma;
  }

  /** Convertit un lieu Prisma vers le contrat de lecture. */
  private toReadLieu(lieu: Lieu): ReadLieu {
    return { id: lieu.id, nom: lieu.nom };
  }

  /** Liste les lieux triés par nom. */
  async findAll(tx?: DbClient): Promise<ReadLieu[]> {
    const lieux = await this.client(tx).lieu.findMany({
      orderBy: { nom: 'asc' },
    });
    return lieux.map((l) => this.toReadLieu(l));
  }

  /** Renvoie le lieu par identifiant. */
  async findById(id: number, tx?: DbClient): Promise<ReadLieu> {
    const lieu = await this.client(tx).lieu.findFirstOrThrow({
      where: { id },
    });
    return this.toReadLieu(lieu);
  }

  /** Crée le lieu. */
  async create(lieu: CreateLieu, tx?: DbClient): Promise<ReadLieu> {
    const created = await this.client(tx).lieu.create({
      data: { nom: lieu.nom },
    });
    return this.toReadLieu(created);
  }

  /** Met à jour le nom s'il est fourni. */
  async updatePartial(
    id: number,
    lieu: UpdatePartialLieu,
    tx?: DbClient,
  ): Promise<ReadLieu> {
    const updated = await this.client(tx).lieu.update({
      where: { id },
      data: { nom: lieu.nom ?? undefined },
    });
    return this.toReadLieu(updated);
  }
}
