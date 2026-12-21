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
  ForbiddenException,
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
import { RequiertPermissions } from '../securite/authorization/require-permissions.decorator.js';
import { PERMISSIONS } from '../securite/permissions/permission-codes.js';
import type { RacineSuppression } from './domain/graphe-suppression.js';
import { PERMISSION_SUPPRESSION_PAR_RACINE } from './domain/permission-par-racine.js';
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

/** Refuse la demande si l'utilisateur ne peut pas supprimer ce type d'élément. */
function verifierDroitDeSuppression(auth: AuthContext, ressource: RacineSuppression): void {
  const requise = PERMISSION_SUPPRESSION_PAR_RACINE[ressource];
  if (!auth.utilisateur.permissions.includes(requise)) {
    throw new ForbiddenException(`Permissions insuffisantes: ${requise}.`);
  }
}

/**
 * Demandes de suppression logique : une demande couvre un élément, ses tables
 * de regroupement et ses éléments dépendants ; elle est décidée en une fois.
 */
@ApiTags('Demandes de suppression')
@Controller('deletion-requests')
export class DemandeSuppressionController {
  constructor(private readonly demandes: DemandeSuppressionService) {}

  /**
   * Calcule l'arbre des éléments qu'entraînerait une demande, sans rien écrire.
   *
   * @throws ForbiddenException si l'utilisateur n'a pas le droit de supprimer ce type d'élément.
   */
  @Get('preview')
  @RequiertPermissions(PERMISSIONS.suppression.creer)
  @ApiOperation({ summary: 'Aperçu des éléments qu’entraînerait une demande' })
  @ApiOkResponse({ type: ElementArbreDto, isArray: true })
  async apercu(
    @Query() cible: CibleSuppressionDto,
    @AuthCourante() auth: AuthContext,
  ): Promise<ElementArbreDto[]> {
    verifierDroitDeSuppression(auth, cible.ressource);
    const { modele, identifiant } = await this.demandes.resoudreRacine(
      cible.ressource,
      cible.identifiant,
    );
    const arbre = await this.demandes.apercu(modele, identifiant, cible.avecFilles);
    return arbre.map(versElementArbre);
  }

  /**
   * Crée une demande de suppression ; tous ses éléments passent en attente.
   *
   * @throws ForbiddenException si l'utilisateur n'a pas le droit de supprimer ce type d'élément.
   */
  @Post()
  @Notifier('SUPPRESSION_DEMANDEE')
  @RequiertPermissions(PERMISSIONS.suppression.creer)
  @ActionMetier('Demande de suppression')
  @ApiOperation({ summary: 'Demander la suppression d’un élément' })
  @ApiCreatedResponse({ type: DemandeSuppressionDto })
  async creer(
    @Body() corps: CreerDemandeSuppressionDto,
    @AuthCourante() auth: AuthContext,
  ): Promise<DemandeSuppressionDto> {
    verifierDroitDeSuppression(auth, corps.ressource);
    const racine = await this.demandes.resoudreRacine(corps.ressource, corps.identifiant);
    const demande = await this.demandes.demander({
      ...racine,
      avecFilles: corps.avecFilles,
      motif: corps.motif,
      demandeurId: auth.utilisateur.id,
    });
    return versDetail(await this.demandes.detail(demande.id));
  }

  /** Liste les demandes par page, les plus récentes d'abord, filtrées par statut. */
  @Get()
  @RequiertPermissions(PERMISSIONS.suppression.lire)
  @ApiOperation({ summary: 'Lister les demandes de suppression' })
  @ApiOkResponse({ type: PageDemandesSuppressionDto })
  async lister(@Query() query: ListeDemandesQueryDto): Promise<PageDemandesSuppressionDto> {
    const page = await this.demandes.lister(query);
    return { ...page, demandes: page.demandes.map(versResume) };
  }

  /** Renvoie une demande et tous ses éléments. */
  @Get(':id')
  @RequiertPermissions(PERMISSIONS.suppression.lire)
  @ApiOperation({ summary: 'Détail d’une demande et de tous ses éléments' })
  @ApiOkResponse({ type: DemandeSuppressionDto })
  async detail(@Param('id', ParseIntPipe) id: number): Promise<DemandeSuppressionDto> {
    return versDetail(await this.demandes.detail(id));
  }

  /** Approuve une demande d'un autre utilisateur : tous ses éléments sont supprimés. */
  @Post(':id/approve')
  @Notifier('SUPPRESSION_APPROUVEE')
  @HttpCode(HttpStatus.OK)
  @RequiertPermissions(PERMISSIONS.suppression.approuver)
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

  /** Rejette une demande d'un autre utilisateur : tous ses éléments redeviennent actifs. */
  @Post(':id/reject')
  @Notifier('SUPPRESSION_REJETEE')
  @HttpCode(HttpStatus.OK)
  @RequiertPermissions(PERMISSIONS.suppression.rejeter)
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

  /** Annule sa propre demande : tous ses éléments redeviennent actifs. */
  @Post(':id/cancel')
  @Notifier('SUPPRESSION_ANNULEE')
  @HttpCode(HttpStatus.OK)
  @RequiertPermissions(PERMISSIONS.suppression.creer)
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
