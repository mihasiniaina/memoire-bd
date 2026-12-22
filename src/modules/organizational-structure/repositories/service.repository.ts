import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import type { Service } from '../../../generated/prisma/client.js';
import type { DbClient } from '../../../infrastructure/prisma/db-client.type.js';
import type {
  CreateService,
  ReadService,
  UpdateService,
} from '../types/service.types.js';
import { HandlePrismaErrors } from '../../../common/decorators/handle-prisma-errors.decorator.js';
import { versionDe } from '../../../common/concurrence/version.js';

/**
 * Accès aux données de la table `service`. Le paramètre `tx` optionnel permet
 * d'exécuter chaque méthode dans une transaction en cours. Les erreurs Prisma
 * sont traduites par `@HandlePrismaErrors` (ex. `RecordNotFoundError` pour
 * les méthodes `findFirstOrThrow` et `update`).
 */
@Injectable()
@HandlePrismaErrors({ exclude: ['toReadService'] })
export class ServiceRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Client de la transaction si fourni, sinon le client Prisma. */
  private client(tx?: DbClient): DbClient {
    return tx ?? this.prisma;
  }

  /** Convertit un service Prisma vers le contrat de lecture. */
  private toReadService(service: Service): ReadService {
    return {
      codeService: service.codeService,
      nom: service.nom,
      codeDirection: service.codeDirection,
      version: versionDe(service.updatedAt),
    };
  }

  /** Liste les services triés par direction puis par nom. */
  async findAll(tx?: DbClient): Promise<ReadService[]> {
    const services = await this.client(tx).service.findMany({
      orderBy: [{ codeDirection: 'asc' }, { nom: 'asc' }],
    });
    return services.map((service) => this.toReadService(service));
  }

  /** Liste les services de la direction, triés par nom. */
  async findByCodeDirection(
    codeDirection: string,
    tx?: DbClient,
  ): Promise<ReadService[]> {
    const services = await this.client(tx).service.findMany({
      where: { codeDirection },
      orderBy: { nom: 'asc' },
    });
    return services.map((service) => this.toReadService(service));
  }

  /** Renvoie le service par code, ou `null` s'il n'existe pas. */
  async findById(
    codeService: string,
    tx?: DbClient,
  ): Promise<ReadService | null> {
    const service = await this.client(tx).service.findFirst({
      where: { codeService },
    });
    return service ? this.toReadService(service) : null;
  }

  /** Crée le service. */
  async create(service: CreateService, tx?: DbClient): Promise<ReadService> {
    const created = await this.client(tx).service.create({ data: service });
    return this.toReadService(created);
  }

  /** Met à jour le nom ou la direction du service. */
  async update(
    codeService: string,
    service: UpdateService,
    tx?: DbClient,
  ): Promise<ReadService> {
    const updated = await this.client(tx).service.update({
      where: { codeService },
      data: service,
    });
    return this.toReadService(updated);
  }

  /** Supprime le service. */
  async delete(codeService: string, tx?: DbClient): Promise<void> {
    await this.client(tx).service.delete({ where: { codeService } });
  }
}
