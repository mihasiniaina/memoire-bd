import { ConflictException, Injectable } from '@nestjs/common';
import { versionDe, versionPerimee } from '../../../common/concurrence/version.js';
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
    return { id: lieu.id, nom: lieu.nom, version: versionDe(lieu.updatedAt) };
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

  /**
   * Refuse un nom déjà pris (comparaison sans tenir compte de la casse).
   *
   * @throws ConflictException si un autre enregistrement porte ce nom.
   */
  private async assertNomLibre(nom: string, tx?: DbClient, exclureId?: number): Promise<void> {
    const existant = await this.client(tx).lieu.findFirst({
      where: {
        nom: { equals: nom, mode: 'insensitive' },
        ...(exclureId === undefined ? {} : { id: { not: exclureId } }),
      },
      select: { id: true },
    });
    if (existant) {
      throw new ConflictException(`Le lieu « ${nom} » existe déjà.`);
    }
  }

  /** Crée le lieu. */
  async create(lieu: CreateLieu, tx?: DbClient): Promise<ReadLieu> {
    await this.assertNomLibre(lieu.nom, tx);
    const created = await this.client(tx).lieu.create({
      data: { nom: lieu.nom },
    });
    return this.toReadLieu(created);
  }

  /**
   * Met à jour le nom s'il est fourni. Avec `version`, l'écriture n'a lieu que si
   * le lieu n'a pas été modifié depuis (condition évaluée dans le même UPDATE).
   *
   * @throws RecordNotFoundError si le lieu n'existe pas.
   * @throws PreconditionFailedException (412) si la version ne correspond plus.
   */
  async updatePartial(
    id: number,
    lieu: UpdatePartialLieu,
    tx?: DbClient,
    version?: Date,
  ): Promise<ReadLieu> {
    if (version) {
      if (lieu.nom) await this.assertNomLibre(lieu.nom, tx, id);
      const { count } = await this.client(tx).lieu.updateMany({
        where: { id, updatedAt: version },
        data: { nom: lieu.nom ?? undefined },
      });
      const actuel = await this.findById(id, tx);
      if (count === 0) throw versionPerimee();
      return actuel;
    }
    if (lieu.nom) await this.assertNomLibre(lieu.nom, tx, id);
    const updated = await this.client(tx).lieu.update({
      where: { id },
      data: { nom: lieu.nom ?? undefined },
    });
    return this.toReadLieu(updated);
  }
}
