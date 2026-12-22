import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
} from '@nestjs/common';
import { ReadBeneficiaryUseCase } from './use-cases/beneficiary.read.js';
import { UpdateBeneficiaryUseCase } from './use-cases/beneficiary.update.js';
import { UpdateObservationBeneficiaryDto } from './dtos/update-observation-beneficiary.dto.js';
import { ApiOkResponse } from '@nestjs/swagger';
import { BeneficiaryResponseDto } from './dtos/beneficiary-response.dto.js';
import { ActionMetier } from '../../infrastructure/journalisation/action-metier.decorator.js';
import { Notifier } from '../notification/notifier.decorator.js';
import { RequiertPermissions } from '../securite/authorization/require-permissions.decorator.js';
import { PERMISSIONS } from '../securite/permissions/permission-codes.js';
import { ApiIfMatch, VersionAttendue } from '../../common/concurrence/version.js';

/** Consultation des bénéficiaires (agents, conjoints, enfants) ; la lecture exige `beneficiaires.lire`. */
@Controller('beneficiaries')
@RequiertPermissions(PERMISSIONS.beneficiaires.lire)
export class BeneficiaryController {
  constructor(
    private readonly readBeneficiaryUseCase: ReadBeneficiaryUseCase,
    private readonly updateBeneficiaryUseCase: UpdateBeneficiaryUseCase,
  ) {}

  /** Liste tous les bénéficiaires, triés par nom puis prénom. */
  @Get()
  @ApiOkResponse({ type: BeneficiaryResponseDto, isArray: true })
  async findAll(): Promise<BeneficiaryResponseDto[]> {
    return this.readBeneficiaryUseCase.listAll();
  }

  /** Liste l'agent et les membres de sa famille bénéficiaires. */
  @Get('by-matricule/:matricule')
  @ApiOkResponse({ type: BeneficiaryResponseDto, isArray: true })
  async findByMatricule(
    @Param('matricule', ParseIntPipe) matricule: number,
  ): Promise<BeneficiaryResponseDto[]> {
    return this.readBeneficiaryUseCase.findByMatricule(matricule);
  }

  /** Renvoie un bénéficiaire par son IDP. */
  @Get(':idp')
  @ApiOkResponse({ type: BeneficiaryResponseDto })
  async findByIdp(@Param('idp') idp: string): Promise<BeneficiaryResponseDto> {
    return this.readBeneficiaryUseCase.findByIdp(idp);
  }

  /** Modifie l'observation de l'IDP d'un bénéficiaire. */
  @Patch(':idp/observation')

  @RequiertPermissions(PERMISSIONS.beneficiaires.modifier)
  @Notifier('BENEFICIAIRE_MODIFIE')
  @ActionMetier('Mise à jour de l’observation d’un bénéficiaire')
  @ApiOkResponse({ type: BeneficiaryResponseDto })
  @ApiIfMatch()
  async updateObservation(
    @Param('idp') idp: string,
    @Body() body: UpdateObservationBeneficiaryDto,
    @VersionAttendue() version?: Date,
  ): Promise<BeneficiaryResponseDto> {
    return await this.updateBeneficiaryUseCase.updateObservation(idp, body, version);
  }
}
