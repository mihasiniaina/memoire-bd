import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import type { Prestataire } from '../../../generated/prisma/client.js';
import type { DbClient } from '../../../infrastructure/prisma/db-client.type.js';
import {
  ProviderStatus,
  type CreateProvider,
  type FilterProvider,
  type ReadProvider,
  type UpdatePartialProvider,
} from '../types/provider.types.js';
import { HandlePrismaErrors } from '../../../common/decorators/handle-prisma-errors.decorator.js';
import { versionDe } from '../../../common/concurrence/version.js';

/**
 * Accès aux données de la table `prestataire`. Le paramètre `tx` optionnel permet
 * d'exécuter chaque méthode dans une transaction en cours. Les erreurs Prisma
 * sont traduites par `@HandlePrismaErrors` (ex. `RecordNotFoundError` pour
 * les méthodes `findFirstOrThrow` et `update`).
 */
@Injectable()
@HandlePrismaErrors({ exclude: ['toReadProvider'] })
export class ProviderRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Client de la transaction si fourni, sinon le client Prisma. */
  private client(tx?: DbClient): DbClient {
    return tx ?? this.prisma;
  }

  /** Convertit un prestataire Prisma vers le contrat de lecture (sans le chemin de la convention). */
  private toReadProvider(provider: Prestataire): ReadProvider {
    return {
      id: provider.id,
      nom: provider.nom,
      adresse: provider.adresse,
      statut: ProviderStatus[provider.statut],
      nif: provider.nif,
      stat: provider.stat,
      dateDebutConvention: provider.dateDebutConvention,
      dateFinConvention: provider.dateFinConvention,
      listePrestation: provider.listePrestation,
      echeanceRenouvellement: provider.echeanceRenouvellement,
      echeanceResiliation: provider.echeanceResiliation,
      observation: provider.observation,
      lieuID: provider.lieuID,
      categorieID: provider.categorieID,
      version: versionDe(provider.updatedAt),
    };
  }

  /** Liste les prestataires triés par nom. */
  async findAll(tx?: DbClient): Promise<ReadProvider[]> {
    const providers = await this.client(tx).prestataire.findMany({
      orderBy: { nom: 'asc' },
    });
    return providers.map((p) => this.toReadProvider(p));
  }

  /** Liste les prestataires filtrés par lieu et catégorie (filtres absents ignorés), triés par nom. */
  async findByFilter(
    filter: FilterProvider,
    tx?: DbClient,
  ): Promise<ReadProvider[]> {
    const providers = await this.client(tx).prestataire.findMany({
      where: {
        lieuID: filter.lieuID ?? undefined,
        categorieID: filter.categorieID ?? undefined,
        ...(filter.nom ? { nom: { contains: filter.nom, mode: 'insensitive' as const } } : {}),
      },
      orderBy: { nom: 'asc' },
    });
    return providers.map((p) => this.toReadProvider(p));
  }

  /** Renvoie le prestataire par identifiant. */
  async findById(id: number, tx?: DbClient): Promise<ReadProvider> {
    const provider = await this.client(tx).prestataire.findFirstOrThrow({
      where: { id },
    });
    return this.toReadProvider(provider);
  }

  /** Crée le prestataire. */
  async create(provider: CreateProvider, tx?: DbClient): Promise<ReadProvider> {
    const created = await this.client(tx).prestataire.create({
      data: provider,
    });
    return this.toReadProvider(created);
  }

  /** Renvoie le chemin de la convention, ou `null` si aucune n'est enregistrée. */
  async findConventionPath(id: number, tx?: DbClient): Promise<string | null> {
    const provider = await this.client(tx).prestataire.findFirstOrThrow({
      where: { id },
      select: { conventionPath: true },
    });
    return provider.conventionPath;
  }

  /** Remplace le chemin de la convention. */
  async updateConventionPath(
    id: number,
    conventionPath: string,
    tx?: DbClient,
  ): Promise<ReadProvider> {
    const updated = await this.client(tx).prestataire.update({
      where: { id },
      data: { conventionPath },
    });
    return this.toReadProvider(updated);
  }

  /** Met à jour les champs définis (les valeurs `undefined` sont ignorées). */
  async updatePartial(
    id: number,
    provider: UpdatePartialProvider,
    tx?: DbClient,
  ): Promise<ReadProvider> {
    const updated = await this.client(tx).prestataire.update({
      where: { id },
      data: Object.fromEntries(
        Object.entries(provider).filter(([, value]) => value !== undefined),
      ),
    });
    return this.toReadProvider(updated);
  }
}
