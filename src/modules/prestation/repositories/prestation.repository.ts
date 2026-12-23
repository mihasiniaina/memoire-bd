import { ConflictException, Injectable } from '@nestjs/common';
import { HandlePrismaErrors } from '../../../common/decorators/handle-prisma-errors.decorator.js';
import { versionDe } from '../../../common/concurrence/version.js';
import { cleTexte } from '../../../common/utils/cle-texte.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import type { DbClient } from '../../../infrastructure/prisma/db-client.type.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import type {
  CreatePrestation,
  ReadPrestation,
  UpdatePartialPrestation,
} from '../types/prestation.types.js';

/** Colonnes lues, avec le nombre de prestataires non supprimés. */
const SELECTION = {
  id: true,
  nom: true,
  updatedAt: true,
  _count: {
    select: { prestataires: { where: { prestataire: { suppressionStatut: null } } } },
  },
} satisfies Prisma.PrestationSelect;

type PrestationLue = Prisma.PrestationGetPayload<{ select: typeof SELECTION }>;

/**
 * Accès aux données de la table `prestations`. Deux noms de même clé
 * ({@link cleTexte}) désignent la même prestation. Les erreurs Prisma sont
 * traduites par `@HandlePrismaErrors`.
 */
@Injectable()
@HandlePrismaErrors({ exclude: ['toReadPrestation'] })
export class PrestationRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Client de la transaction si fourni, sinon le client Prisma. */
  private client(tx?: DbClient): DbClient {
    return tx ?? this.prisma;
  }

  /** Convertit une prestation Prisma vers le contrat de lecture. */
  private toReadPrestation(prestation: PrestationLue): ReadPrestation {
    return {
      id: prestation.id,
      nom: prestation.nom,
      nombrePrestataires: prestation._count.prestataires,
      version: versionDe(prestation.updatedAt),
    };
  }

  /** Liste les prestations triées par nom. */
  async findAll(tx?: DbClient): Promise<ReadPrestation[]> {
    const prestations = await this.client(tx).prestation.findMany({
      select: SELECTION,
      orderBy: { cle: 'asc' },
    });
    return prestations.map((p) => this.toReadPrestation(p));
  }

  /** Renvoie la prestation par identifiant. */
  async findById(id: number, tx?: DbClient): Promise<ReadPrestation> {
    const prestation = await this.client(tx).prestation.findFirstOrThrow({
      where: { id },
      select: SELECTION,
    });
    return this.toReadPrestation(prestation);
  }

  /**
   * Refuse un nom désignant déjà une autre prestation. Deux écritures
   * simultanées sont départagées par l'index unique de la base.
   *
   * @throws ConflictException si une autre prestation a la même clé.
   */
  private async assertNomLibre(cle: string, tx?: DbClient, exclureId?: number): Promise<void> {
    const existante = await this.client(tx).prestation.findFirst({
      where: { cle, ...(exclureId === undefined ? {} : { id: { not: exclureId } }) },
      select: { nom: true },
    });
    if (existante) {
      throw new ConflictException(`La prestation « ${existante.nom} » existe déjà.`);
    }
  }

  /** Crée la prestation. */
  async create(prestation: CreatePrestation, tx?: DbClient): Promise<ReadPrestation> {
    const cle = cleTexte(prestation.nom);
    await this.assertNomLibre(cle, tx);
    const creee = await this.client(tx).prestation.create({
      data: { nom: prestation.nom, cle },
      select: SELECTION,
    });
    return this.toReadPrestation(creee);
  }

  /** Renomme la prestation si un nom est fourni. */
  async updatePartial(
    id: number,
    prestation: UpdatePartialPrestation,
    tx?: DbClient,
  ): Promise<ReadPrestation> {
    if (prestation.nom == null) return this.findById(id, tx);
    const cle = cleTexte(prestation.nom);
    await this.assertNomLibre(cle, tx, id);
    const modifiee = await this.client(tx).prestation.update({
      where: { id },
      data: { nom: prestation.nom, cle },
      select: SELECTION,
    });
    return this.toReadPrestation(modifiee);
  }
}
