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

@Injectable()
@HandlePrismaErrors()
export class BeneficiaryRepository {
  constructor(private readonly prisma: PrismaService) {}

  private client(tx?: DbClient): DbClient {
    return tx ?? this.prisma;
  }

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

  async findAll(tx?: DbClient): Promise<ReadBeneficiary[]> {
    const beneficiaries = await this.client(tx).beneficiaire.findMany({
      include: BENEFICIARY_INCLUDE,
      orderBy: [{ personne: { nom: 'asc' } }, { personne: { prenom: 'asc' } }],
    });

    return beneficiaries.map((b) => toReadBeneficiary(b));
  }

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

  async findByIdp(idp: string, tx?: DbClient): Promise<ReadBeneficiary> {
    const beneficiary = await this.client(tx).beneficiaire.findFirstOrThrow({
      where: { idp },
      include: BENEFICIARY_INCLUDE,
    });
    return toReadBeneficiary(beneficiary);
  }
}
