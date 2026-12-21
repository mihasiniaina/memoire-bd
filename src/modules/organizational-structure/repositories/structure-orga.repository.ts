import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import type {
  Prisma,
  StructureOrganisationnelle,
} from '../../../generated/prisma/client.js';
import type { DbClient } from '../../../infrastructure/prisma/db-client.type.js';
import {
  StructureOrganisationnelleType,
  type CreateStructureOrganisationnelle,
  type ReadStructureOrganisationnelle,
  type UpdateStructureOrganisationnelle,
  type ReadStructureName,
} from '../types/structure-orga.types.js';
import { HandlePrismaErrors } from '../../../common/decorators/handle-prisma-errors.decorator.js';

const STRUCTURE_WITH_NAMES_INCLUDE = {
  agence: true,
  direction: true,
} satisfies Prisma.StructureOrganisationnelleInclude;

type StructureWithNames = Prisma.StructureOrganisationnelleGetPayload<{
  include: typeof STRUCTURE_WITH_NAMES_INCLUDE;
}>;

/**
 * Accès aux données de la table `structure_organisationnelle`. Le paramètre `tx` optionnel permet
 * d'exécuter chaque méthode dans une transaction en cours. Les erreurs Prisma
 * sont traduites par `@HandlePrismaErrors` (ex. `RecordNotFoundError` pour
 * les méthodes `findFirstOrThrow` et `update`).
 */
@Injectable()
@HandlePrismaErrors({
  exclude: ['toReadStructureOrganisationnelle', 'toReadStructureName'],
})
export class StructureOrganisationnelleRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Client de la transaction si fourni, sinon le client Prisma. */
  private client(tx?: DbClient): DbClient {
    return tx ?? this.prisma;
  }

  /** Convertit une structure Prisma vers le contrat de lecture. */
  private toReadStructureOrganisationnelle(
    structure: StructureOrganisationnelle,
  ): ReadStructureOrganisationnelle {
    return {
      id: structure.id,
      structureOrganisationnelleType:
        StructureOrganisationnelleType[
          structure.structureOrganisationnelleType
        ],
    };
  }

  /** Convertit une structure et le nom de son agence ou de sa direction. */
  private toReadStructureName(
    structure: StructureWithNames,
  ): ReadStructureName {
    return {
      id: structure.id,
      structureOrganisationnelleType:
        StructureOrganisationnelleType[
          structure.structureOrganisationnelleType
        ],
      nomAgence: structure.agence?.nomAgence ?? null,
      nomDirection: structure.direction?.nom ?? null,
    };
  }

  /** Liste les structures, sans tri. */
  async findAll(tx?: DbClient): Promise<ReadStructureOrganisationnelle[]> {
    const structures =
      await this.client(tx).structureOrganisationnelle.findMany();
    return structures.map((structure) =>
      this.toReadStructureOrganisationnelle(structure),
    );
  }

  /** Renvoie la structure par identifiant avec le nom de son agence ou de sa direction. */
  async findById(id: string, tx?: DbClient): Promise<ReadStructureName> {
    const structure = await this.client(
      tx,
    ).structureOrganisationnelle.findFirstOrThrow({
      where: { id },
      include: STRUCTURE_WITH_NAMES_INCLUDE,
    });

    return this.toReadStructureName(structure);
  }

  /** Crée la structure. */
  async create(
    structure: CreateStructureOrganisationnelle,
    tx?: DbClient,
  ): Promise<ReadStructureOrganisationnelle> {
    const created = await this.client(tx).structureOrganisationnelle.create({
      data: structure,
    });
    return this.toReadStructureOrganisationnelle(created);
  }

  /** Met à jour la structure. */
  async update(
    id: string,
    structure: UpdateStructureOrganisationnelle,
    tx?: DbClient,
  ): Promise<ReadStructureOrganisationnelle> {
    const updated = await this.client(tx).structureOrganisationnelle.update({
      where: { id },
      data: structure,
    });
    return this.toReadStructureOrganisationnelle(updated);
  }

  /** Supprime la structure. */
  async delete(id: string, tx?: DbClient): Promise<void> {
    await this.client(tx).structureOrganisationnelle.delete({ where: { id } });
  }
}
