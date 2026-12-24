import { Controller, Get, NotFoundException, Param, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { PeriodeMoisQueryDto } from '../../common/dtos/periode-mois.dto.js';
import { periodeMois } from '../../common/utils/periode-mois.js';
import { RequiertPermissions } from '../securite/authorization/require-permissions.decorator.js';
import { PERMISSIONS } from '../securite/permissions/permission-codes.js';
import { jugerPrestataires } from './domain/avis-prestataire.js';
import {
  BeneficiaireStatistiqueDto,
  DetailBeneficiaireDto,
  StatistiquesAttestationsDto,
} from './dtos/statistiques.dto.js';
import { StatistiquesRepository } from './repositories/statistiques.repository.js';

/** Statistiques des attestations demandées entre deux mois inclus (12 au plus). Lecture seule. */
@ApiTags('Statistiques')
@Controller('statistiques')
export class StatistiquesController {
  constructor(private readonly statistiques: StatistiquesRepository) {}

  /** Chiffres généraux, sans donnée nominative, avec un avis sur chaque prestataire. */
  @Get('attestations')
  @RequiertPermissions(PERMISSIONS.statistiques.lire)
  @ApiOperation({ summary: 'Statistiques générales des attestations et des prestataires' })
  @ApiOkResponse({ type: StatistiquesAttestationsDto })
  async attestations(@Query() { du, au }: PeriodeMoisQueryDto): Promise<StatistiquesAttestationsDto> {
    const { prestataires, ...reste } = await this.statistiques.attestations(periodeMois(du, au));
    const avis = jugerPrestataires(prestataires);
    return {
      ...reste,
      prestataires: prestataires.map(({ recent: _interne, ...p }, i) => ({ ...p, avis: avis[i] })),
    };
  }

  /** Récapitulatif par bénéficiaire, par nom. */
  @Get('beneficiaires')
  @RequiertPermissions(PERMISSIONS.statistiques.beneficiaires)
  @ApiOperation({ summary: 'Récapitulatif des attestations de chaque bénéficiaire' })
  @ApiOkResponse({ type: [BeneficiaireStatistiqueDto] })
  async beneficiaires(@Query() { du, au }: PeriodeMoisQueryDto): Promise<BeneficiaireStatistiqueDto[]> {
    return this.statistiques.beneficiaires(periodeMois(du, au));
  }

  /** Prestations d'un bénéficiaire, et chez quels prestataires. */
  @Get('beneficiaires/:idp')
  @RequiertPermissions(PERMISSIONS.statistiques.beneficiaires)
  @ApiOperation({ summary: 'Prestations d’un bénéficiaire, et chez quels prestataires' })
  @ApiOkResponse({ type: DetailBeneficiaireDto })
  async beneficiaire(
    @Param('idp') idp: string,
    @Query() { du, au }: PeriodeMoisQueryDto,
  ): Promise<DetailBeneficiaireDto> {
    const detail = await this.statistiques.beneficiaire(idp, periodeMois(du, au));
    if (!detail) throw new NotFoundException('Bénéficiaire introuvable.');
    return detail;
  }
}
