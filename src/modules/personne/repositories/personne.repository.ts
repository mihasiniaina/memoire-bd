import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import type { Personne } from '../../../generated/prisma/client.js';
import type { DbClient } from '../../../infrastructure/prisma/db-client.type.js';
import {
  Sexe,
  type CreatePersonne,
  type ReadPersonne,
  type UpdatePartialPersonne,
} from '../personne.types.js';
import { HandlePrismaErrors } from '../../../common/decorators/handle-prisma-errors.decorator.js';

/**
 * Accès aux données de la table `personne`. Le paramètre `tx` optionnel permet
 * d'exécuter chaque méthode dans une transaction en cours. Les erreurs Prisma
 * sont traduites par `@HandlePrismaErrors` (ex. `RecordNotFoundError` pour
 * les méthodes `findFirstOrThrow` et `update`).
 */
@Injectable()
@HandlePrismaErrors({ exclude: ['toReadPersonne'] })
export class PersonneRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Client de la transaction si fourni, sinon le client Prisma. */
  private client(tx?: DbClient): DbClient {
    return tx ?? this.prisma;
  }

  /** Convertit une personne Prisma vers le contrat de lecture (enum de sexe public). */
  private toReadPersonne(personne: Personne): ReadPersonne {
    return { ...personne, sexe: Sexe[personne.sexe] };
  }

  /** Renvoie la personne par identifiant. */
  async findById(id: number, tx?: DbClient): Promise<ReadPersonne> {
    const personne = await this.client(tx).personne.findFirstOrThrow({
      where: { id },
    });
    return this.toReadPersonne(personne);
  }

  /** Crée la personne. */
  async create(personne: CreatePersonne, tx?: DbClient): Promise<ReadPersonne> {
    const createdPersonne = await this.client(tx).personne.create({
      data: personne,
    });
    return this.toReadPersonne(createdPersonne);
  }

  /** Met à jour les champs renseignés (les valeurs vides sont ignorées). */
  async update(
    id: number,
    personne: UpdatePartialPersonne,
    tx?: DbClient,
  ): Promise<ReadPersonne> {
    const updatedPersonne = await this.client(tx).personne.update({
      where: { id },
      data: {
        nom: personne.nom ? personne.nom : undefined,
        prenom: personne.prenom ? personne.prenom : undefined,
        dateNaissance: personne.dateNaissance
          ? personne.dateNaissance
          : undefined,
        sexe: personne.sexe ? personne.sexe : undefined,
      },
    });
    return this.toReadPersonne(updatedPersonne);
  }

  /** Supprime la personne. */
  async delete(id: number, tx?: DbClient): Promise<void> {
    await this.client(tx).personne.delete({ where: { id } });
  }
}
