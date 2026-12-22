import { ConflictException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import type { CategoriePrestataire } from '../../../generated/prisma/client.js';
import type { DbClient } from '../../../infrastructure/prisma/db-client.type.js';
import type {
  CreateProviderCategory,
  ReadProviderCategory,
  UpdatePartialProviderCategory,
} from '../types/provider-category.types.js';
import { HandlePrismaErrors } from '../../../common/decorators/handle-prisma-errors.decorator.js';
import { versionDe } from '../../../common/concurrence/version.js';

/**
 * Accès aux données de la table `categorie_prestataire`. Le paramètre `tx` optionnel permet
 * d'exécuter chaque méthode dans une transaction en cours. Les erreurs Prisma
 * sont traduites par `@HandlePrismaErrors` (ex. `RecordNotFoundError` pour
 * les méthodes `findFirstOrThrow` et `update`).
 */
@Injectable()
@HandlePrismaErrors({ exclude: ['toReadProviderCategory'] })
export class ProviderCategoryRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Client de la transaction si fourni, sinon le client Prisma. */
  private client(tx?: DbClient): DbClient {
    return tx ?? this.prisma;
  }

  /** Convertit une catégorie Prisma vers le contrat de lecture. */
  private toReadProviderCategory(
    category: CategoriePrestataire,
  ): ReadProviderCategory {
    return { id: category.id, nom: category.nom, version: versionDe(category.updatedAt) };
  }

  /** Liste les catégories triées par nom. */
  async findAll(tx?: DbClient): Promise<ReadProviderCategory[]> {
    const categories = await this.client(tx).categoriePrestataire.findMany({
      orderBy: { nom: 'asc' },
    });
    return categories.map((c) => this.toReadProviderCategory(c));
  }

  /** Renvoie la catégorie par identifiant. */
  async findById(id: number, tx?: DbClient): Promise<ReadProviderCategory> {
    const category = await this.client(
      tx,
    ).categoriePrestataire.findFirstOrThrow({
      where: { id },
    });
    return this.toReadProviderCategory(category);
  }

  /**
   * Refuse un nom déjà pris (comparaison sans tenir compte de la casse).
   *
   * @throws ConflictException si un autre enregistrement porte ce nom.
   */
  private async assertNomLibre(nom: string, tx?: DbClient, exclureId?: number): Promise<void> {
    const existant = await this.client(tx).categoriePrestataire.findFirst({
      where: {
        nom: { equals: nom, mode: 'insensitive' },
        ...(exclureId === undefined ? {} : { id: { not: exclureId } }),
      },
      select: { id: true },
    });
    if (existant) {
      throw new ConflictException(`La catégorie de prestataire « ${nom} » existe déjà.`);
    }
  }

  /** Crée la catégorie. */
  async create(
    category: CreateProviderCategory,
    tx?: DbClient,
  ): Promise<ReadProviderCategory> {
    await this.assertNomLibre(category.nom, tx);
    const created = await this.client(tx).categoriePrestataire.create({
      data: { nom: category.nom },
    });
    return this.toReadProviderCategory(created);
  }

  /** Met à jour le nom s'il est fourni. */
  async updatePartial(
    id: number,
    category: UpdatePartialProviderCategory,
    tx?: DbClient,
  ): Promise<ReadProviderCategory> {
    if (category.nom) await this.assertNomLibre(category.nom, tx, id);
    const updated = await this.client(tx).categoriePrestataire.update({
      where: { id },
      data: { nom: category.nom ?? undefined },
    });
    return this.toReadProviderCategory(updated);
  }
}
