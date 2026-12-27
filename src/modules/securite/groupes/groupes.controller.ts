import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { AuthContext } from '../../auth/auth.types.js';
import { AuthCourante } from '../../auth/decorators/auth-courante.decorator.js';
import { CsrfGuard } from '../../auth/guards/csrf.guard.js';
import { RequiertPermissions } from '../authorization/require-permissions.decorator.js';
import { ReserveSuperAdmin } from '../authorization/reserve-super-admin.decorator.js';
import {
  CreerGroupeDto,
  DefinirMembresGroupeDto,
  DefinirRolesGroupeDto,
  GroupeDetailResponseDto,
  GroupeResponseDto,
  ModifierGroupeDto,
} from './dtos/groupe.dto.js';
import { GroupesService } from './groupes.service.js';
import { Notifier } from '../../notification/notifier.decorator.js';

/** Administration des groupes métier, de leurs rôles et de leurs membres. */
@ApiTags('Sécurité - Groupes')
@Controller('groupes')
@UseGuards(CsrfGuard)
export class GroupesController {
  constructor(private readonly groupes: GroupesService) {}

  /** Liste les groupes par type puis par code. */
  @Get()
  @RequiertPermissions('groupes.lire')
  @ApiOperation({ summary: 'Lister les groupes métier' })
  @ApiOkResponse({ type: GroupeResponseDto, isArray: true })
  lister(): Promise<GroupeResponseDto[]> {
    return this.groupes.lister();
  }

  /** Renvoie un groupe avec ses rôles et ses membres. */
  @Get(':id')
  @RequiertPermissions('groupes.lire')
  @ApiOperation({ summary: 'Consulter un groupe, ses rôles et ses membres' })
  @ApiOkResponse({ type: GroupeDetailResponseDto })
  obtenir(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<GroupeDetailResponseDto> {
    return this.groupes.obtenir(id);
  }

  /** Crée un groupe métier. */
  @Post()
  @Notifier('GROUPE_CREE')
  @ReserveSuperAdmin()
  @ApiOperation({ summary: 'Créer un groupe métier' })
  @ApiCreatedResponse({ type: GroupeDetailResponseDto })
  creer(@Body() donnees: CreerGroupeDto): Promise<GroupeDetailResponseDto> {
    return this.groupes.creer(donnees);
  }

  /** Modifie le nom, la description, le type ou l'état actif d'un groupe. */
  @Patch(':id')
  @Notifier('GROUPE_MODIFIE')
  @ReserveSuperAdmin()
  @ApiOperation({ summary: 'Modifier un groupe métier' })
  @ApiOkResponse({ type: GroupeDetailResponseDto })
  modifier(
    @Param('id', ParseIntPipe) id: number,
    @Body() donnees: ModifierGroupeDto,
  ): Promise<GroupeDetailResponseDto> {
    return this.groupes.modifier(id, donnees);
  }

  /** Remplace l'ensemble des rôles portés par un groupe. */
  @Put(':id/roles')
  @Notifier('GROUPE_MODIFIE')
  @ReserveSuperAdmin()
  @ApiOperation({ summary: 'Définir les rôles portés par un groupe' })
  @ApiOkResponse({ type: GroupeDetailResponseDto })
  definirRoles(
    @Param('id', ParseIntPipe) id: number,
    @Body() donnees: DefinirRolesGroupeDto,
  ): Promise<GroupeDetailResponseDto> {
    return this.groupes.definirRoles(id, donnees);
  }

  /** Remplace l'ensemble des membres d'un groupe. */
  @Put(':id/membres')
  @Notifier('GROUPE_MODIFIE')
  @ReserveSuperAdmin()
  @ApiOperation({ summary: 'Définir les membres d’un groupe' })
  @ApiOkResponse({ type: GroupeDetailResponseDto })
  definirMembres(
    @Param('id', ParseIntPipe) id: number,
    @Body() donnees: DefinirMembresGroupeDto,
    @AuthCourante() contexte: AuthContext,
  ): Promise<GroupeDetailResponseDto> {
    return this.groupes.definirMembres(contexte.utilisateur, id, donnees);
  }

  /** Supprime un groupe qui ne contient plus de membres. */
  @Delete(':id')
  @Notifier('GROUPE_SUPPRIME')
  @ReserveSuperAdmin()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Supprimer un groupe vide' })
  @ApiNoContentResponse()
  async supprimer(@Param('id', ParseIntPipe) id: number): Promise<void> {
    await this.groupes.supprimer(id);
  }
}
