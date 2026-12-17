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

@Controller('beneficiaries')
@RequiertPermissions(PERMISSIONS.beneficiaires.lire)
export class BeneficiaryController {
  constructor(
    private readonly readBeneficiaryUseCase: ReadBeneficiaryUseCase,
    private readonly updateBeneficiaryUseCase: UpdateBeneficiaryUseCase,
  ) {}

  @Get()
  @ApiOkResponse({ type: BeneficiaryResponseDto, isArray: true })
  async findAll(): Promise<BeneficiaryResponseDto[]> {
    return this.readBeneficiaryUseCase.listAll();
  }

  @Get('by-matricule/:matricule')
  @ApiOkResponse({ type: BeneficiaryResponseDto, isArray: true })
  async findByMatricule(
    @Param('matricule', ParseIntPipe) matricule: number,
  ): Promise<BeneficiaryResponseDto[]> {
    return this.readBeneficiaryUseCase.findByMatricule(matricule);
  }

  @Get(':idp')
  @ApiOkResponse({ type: BeneficiaryResponseDto })
  async findByIdp(@Param('idp') idp: string): Promise<BeneficiaryResponseDto> {
    return this.readBeneficiaryUseCase.findByIdp(idp);
  }

  @Patch(':idp/observation')

  @RequiertPermissions(PERMISSIONS.beneficiaires.modifier)
  @Notifier('BENEFICIAIRE_MODIFIE')
  @ActionMetier('Mise à jour de l’observation d’un bénéficiaire')
  @ApiOkResponse({ type: BeneficiaryResponseDto })
  async updateObservation(
    @Param('idp') idp: string,
    @Body() body: UpdateObservationBeneficiaryDto,
  ): Promise<BeneficiaryResponseDto> {
    return await this.updateBeneficiaryUseCase.updateObservation(idp, body);
  }
}
