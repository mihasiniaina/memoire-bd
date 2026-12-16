import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ActionMetier } from '../../infrastructure/journalisation/action-metier.decorator.js';
import { AuthCourante } from '../auth/decorators/auth-courante.decorator.js';
import type { AuthContext } from '../auth/auth.types.js';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard.js';
import { PermissionsGuard } from '../securite/authorization/permissions.guard.js';
import { RequiertPermissions } from '../securite/authorization/require-permissions.decorator.js';
import { DemandeSuppressionService } from './demande-suppression.service.js';
import { versDetail, versElementArbre, versResume } from './demande-suppression.mapper.js';
import {
  CibleSuppressionDto,
  CreerDemandeSuppressionDto,
  DecisionDemandeSuppressionDto,
  DemandeSuppressionDto,
  ElementArbreDto,
  ListeDemandesQueryDto,
  PageDemandesSuppressionDto,
} from './dtos/demande-suppression.dto.js';
import { Notifier } from '../notification/notifier.decorator.js';

export const PERMISSION_DEMANDER = 'suppression.demander';
export const PERMISSION_APPROUVER = 'suppression.approuver';

/**
 * Demandes de suppression logique : une demande couvre un élément, ses tables
 * de regroupement et ses éléments dépendants ; elle est décidée en une fois.
 */
@ApiTags('Demandes de suppression')
@Controller('deletion-requests')
@UseGuards(SessionAuthGuard, PermissionsGuard)
export class DemandeSuppressionController {
  constructor(private readonly demandes: DemandeSuppressionService) {}

  @Get('preview')
  @RequiertPermissions(PERMISSION_DEMANDER)
  @ApiOperation({ summary: 'Aperçu des éléments qu’entraînerait une demande' })
  @ApiOkResponse({ type: ElementArbreDto, isArray: true })
  async apercu(@Query() cible: CibleSuppressionDto): Promise<ElementArbreDto[]> {
    const { modele, identifiant } = await this.demandes.resoudreRacine(
      cible.ressource,
      cible.identifiant,
    );
    const arbre = await this.demandes.apercu(modele, identifiant, cible.avecFilles);
    return arbre.map(versElementArbre);
  }

  @Post()
  @Notifier('SUPPRESSION_DEMANDEE')
  @RequiertPermissions(PERMISSION_DEMANDER)
  @ActionMetier('Demande de suppression')
  @ApiOperation({ summary: 'Demander la suppression d’un élément' })
  @ApiCreatedResponse({ type: DemandeSuppressionDto })
  async creer(
    @Body() corps: CreerDemandeSuppressionDto,
    @AuthCourante() auth: AuthContext,
  ): Promise<DemandeSuppressionDto> {
    const racine = await this.demandes.resoudreRacine(corps.ressource, corps.identifiant);
    const demande = await this.demandes.demander({
      ...racine,
      avecFilles: corps.avecFilles,
      motif: corps.motif,
      demandeurId: auth.utilisateur.id,
    });
    return versDetail(await this.demandes.detail(demande.id));
  }

  @Get()
  @ApiOperation({ summary: 'Lister les demandes de suppression' })
  @ApiOkResponse({ type: PageDemandesSuppressionDto })
  async lister(@Query() query: ListeDemandesQueryDto): Promise<PageDemandesSuppressionDto> {
    const page = await this.demandes.lister(query);
    return { ...page, demandes: page.demandes.map(versResume) };
  }

  @Get(':id')
  @ApiOperation({ summary: 'Détail d’une demande et de tous ses éléments' })
  @ApiOkResponse({ type: DemandeSuppressionDto })
  async detail(@Param('id', ParseIntPipe) id: number): Promise<DemandeSuppressionDto> {
    return versDetail(await this.demandes.detail(id));
  }

  @Post(':id/approve')
  @Notifier('SUPPRESSION_APPROUVEE')
  @HttpCode(HttpStatus.OK)
  @RequiertPermissions(PERMISSION_APPROUVER)
  @ActionMetier('Approbation d’une demande de suppression')
  @ApiOperation({ summary: 'Approuver : supprime tous les éléments de la demande' })
  @ApiOkResponse({ type: DemandeSuppressionDto })
  async approuver(
    @Param('id', ParseIntPipe) id: number,
    @Body() corps: DecisionDemandeSuppressionDto,
    @AuthCourante() auth: AuthContext,
  ): Promise<DemandeSuppressionDto> {
    await this.demandes.approuver(id, auth.utilisateur.id, corps.commentaire);
    return versDetail(await this.demandes.detail(id));
  }

  @Post(':id/reject')
  @Notifier('SUPPRESSION_REJETEE')
  @HttpCode(HttpStatus.OK)
  @RequiertPermissions(PERMISSION_APPROUVER)
  @ActionMetier('Rejet d’une demande de suppression')
  @ApiOperation({ summary: 'Rejeter : tous les éléments redeviennent actifs' })
  @ApiOkResponse({ type: DemandeSuppressionDto })
  async rejeter(
    @Param('id', ParseIntPipe) id: number,
    @Body() corps: DecisionDemandeSuppressionDto,
    @AuthCourante() auth: AuthContext,
  ): Promise<DemandeSuppressionDto> {
    await this.demandes.rejeter(id, auth.utilisateur.id, corps.commentaire);
    return versDetail(await this.demandes.detail(id));
  }

  @Post(':id/cancel')
  @Notifier('SUPPRESSION_ANNULEE')
  @HttpCode(HttpStatus.OK)
  @RequiertPermissions(PERMISSION_DEMANDER)
  @ActionMetier('Annulation d’une demande de suppression')
  @ApiOperation({ summary: 'Annuler sa propre demande' })
  @ApiOkResponse({ type: DemandeSuppressionDto })
  async annuler(
    @Param('id', ParseIntPipe) id: number,
    @AuthCourante() auth: AuthContext,
  ): Promise<DemandeSuppressionDto> {
    await this.demandes.annuler(id, auth.utilisateur.id);
    return versDetail(await this.demandes.detail(id));
  }
}
