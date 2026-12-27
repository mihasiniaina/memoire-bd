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
import { CsrfGuard } from '../../auth/guards/csrf.guard.js';
import { RequiertPermissions } from '../authorization/require-permissions.decorator.js';
import { ReserveSuperAdmin } from '../authorization/reserve-super-admin.decorator.js';
import {
  CreerRoleDto,
  DefinirPermissionsRoleDto,
  ModifierRoleDto,
  RoleResponseDto,
} from './dtos/role.dto.js';
import { RolesService } from './roles.service.js';
import { Notifier } from '../../notification/notifier.decorator.js';

/** Administration des rôles métier et de leurs permissions. */
@ApiTags('Sécurité - Rôles')
@Controller('roles')
@UseGuards(CsrfGuard)
export class RolesController {
  constructor(private readonly roles: RolesService) {}

  /** Liste les rôles, rôles système en premier. */
  @Get()
  @RequiertPermissions('roles.lire')
  @ApiOperation({ summary: 'Lister les rôles métier' })
  @ApiOkResponse({ type: RoleResponseDto, isArray: true })
  lister(): Promise<RoleResponseDto[]> {
    return this.roles.lister();
  }

  /** Renvoie un rôle avec ses permissions et le nombre d'utilisateurs et de groupes qui le portent. */
  @Get(':id')
  @RequiertPermissions('roles.lire')
  @ApiOperation({ summary: 'Consulter un rôle et ses permissions' })
  @ApiOkResponse({ type: RoleResponseDto })
  obtenir(@Param('id', ParseIntPipe) id: number): Promise<RoleResponseDto> {
    return this.roles.obtenir(id);
  }

  /** Crée un rôle métier. */
  @Post()
  @Notifier('ROLE_CREE')
  @ReserveSuperAdmin()
  @ApiOperation({ summary: 'Créer un rôle métier' })
  @ApiCreatedResponse({ type: RoleResponseDto })
  creer(@Body() donnees: CreerRoleDto): Promise<RoleResponseDto> {
    return this.roles.creer(donnees);
  }

  /** Modifie le nom, la description ou l'état actif d'un rôle. */
  @Patch(':id')
  @Notifier('ROLE_MODIFIE')
  @ReserveSuperAdmin()
  @ApiOperation({ summary: 'Modifier un rôle métier' })
  @ApiOkResponse({ type: RoleResponseDto })
  modifier(
    @Param('id', ParseIntPipe) id: number,
    @Body() donnees: ModifierRoleDto,
  ): Promise<RoleResponseDto> {
    return this.roles.modifier(id, donnees);
  }

  /** Remplace l'ensemble des permissions d'un rôle non système. */
  @Put(':id/permissions')
  @Notifier('ROLE_MODIFIE')
  @ReserveSuperAdmin()
  @ApiOperation({ summary: 'Définir les permissions d’un rôle' })
  @ApiOkResponse({ type: RoleResponseDto })
  definirPermissions(
    @Param('id', ParseIntPipe) id: number,
    @Body() donnees: DefinirPermissionsRoleDto,
  ): Promise<RoleResponseDto> {
    return this.roles.definirPermissions(id, donnees);
  }

  /** Supprime un rôle non système qui n'est attribué à personne. */
  @Delete(':id')
  @Notifier('ROLE_SUPPRIME')
  @ReserveSuperAdmin()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Supprimer un rôle non attribué' })
  @ApiNoContentResponse()
  async supprimer(@Param('id', ParseIntPipe) id: number): Promise<void> {
    await this.roles.supprimer(id);
  }
}
