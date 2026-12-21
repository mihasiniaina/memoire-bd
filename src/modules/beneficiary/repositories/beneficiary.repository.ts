import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import type { DbClient } from '../../../infrastructure/prisma/db-client.type.js';
import type {
  CreateBeneficiary,
  ReadBeneficiaryBase,
  ReadBeneficiary,
  UpdateObservationBeneficiary,
} from '../types/beneficiary.types.js';
import { buildCodeFamille } from '../utils/build-idp.js';
import {
  BENEFICIARY_INCLUDE,
  toReadBeneficiary,
} from '../utils/beneficiary.mapper.js';
import { HandlePrismaErrors } from '../../../common/decorators/handle-prisma-errors.decorator.js';

/**
 * Accès aux données de la table `beneficiaire`. Le paramètre `tx` optionnel permet
 * d'exécuter chaque méthode dans une transaction en cours. Les erreurs Prisma
 * sont traduites par `@HandlePrismaErrors` (ex. `RecordNotFoundError` pour
 * les méthodes `findFirstOrThrow` et `update`).
 */
@Injectable()
@HandlePrismaErrors()
export class BeneficiaryRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Client de la transaction si fourni, sinon le client Prisma. */
  private client(tx?: DbClient): DbClient {
    return tx ?? this.prisma;
  }

  /** Crée le bénéficiaire en calculant son IDP à partir du matricule et de la catégorie familiale. */
  async create(
    beneficiary: CreateBeneficiary,
    tx?: DbClient,
  ): Promise<ReadBeneficiaryBase> {
    const {
      id,
      agentMatricule,
      observationIDP,
      codeFamille,
      numConjoint,
      numEnfant,
    } = beneficiary;

    const idp = buildCodeFamille(
      agentMatricule,
      codeFamille,
      numEnfant ?? undefined,
      numConjoint ?? undefined,
    );

    return this.client(tx).beneficiaire.create({
      data: { id, idp, observationIDP: observationIDP ?? null },
      select: { id: true, idp: true, observationIDP: true },
    });
  }

  /** Remplace l'observation du bénéficiaire identifié par son IDP. */
  async updateObservation(
    idp: string,
    input: UpdateObservationBeneficiary,
    tx?: DbClient,
  ): Promise<ReadBeneficiary> {
    const updated = await this.client(tx).beneficiaire.update({
      where: { idp },
      data: { observationIDP: input.observationIDP },
      include: BENEFICIARY_INCLUDE,
    });
    return toReadBeneficiary(updated);
  }

  /** Liste les bénéficiaires avec leurs relations, triés par nom puis prénom. */
  async findAll(tx?: DbClient): Promise<ReadBeneficiary[]> {
    const beneficiaries = await this.client(tx).beneficiaire.findMany({
      include: BENEFICIARY_INCLUDE,
      orderBy: [{ personne: { nom: 'asc' } }, { personne: { prenom: 'asc' } }],
    });

    return beneficiaries.map((b) => toReadBeneficiary(b));
  }

  /** Liste les bénéficiaires dont la personne est l'agent ou un membre de sa famille, triés par nom puis prénom. */
  async findByMatricule(
    matricule: number,
    tx?: DbClient,
  ): Promise<ReadBeneficiary[]> {
    const beneficiaries = await this.client(tx).beneficiaire.findMany({
      where: {
        personne: {
          OR: [
            { agent: { is: { matricule } } },
            { familleAgent: { is: { agentMatricule: matricule } } },
          ],
        },
      },
      include: BENEFICIARY_INCLUDE,
      orderBy: [{ personne: { nom: 'asc' } }, { personne: { prenom: 'asc' } }],
    });

    return beneficiaries.map((b) => toReadBeneficiary(b));
  }

  /** Renvoie le bénéficiaire par son IDP. */
  async findByIdp(idp: string, tx?: DbClient): Promise<ReadBeneficiary> {
    const beneficiary = await this.client(tx).beneficiaire.findFirstOrThrow({
      where: { idp },
      include: BENEFICIARY_INCLUDE,
    });
    return toReadBeneficiary(beneficiary);
  }
}
