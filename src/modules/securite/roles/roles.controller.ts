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
import { SessionAuthGuard } from '../../auth/guards/session-auth.guard.js';
import { PermissionsGuard } from '../authorization/permissions.guard.js';
import { RequiertPermissions } from '../authorization/require-permissions.decorator.js';
import {
  CreerRoleDto,
  DefinirPermissionsRoleDto,
  ModifierRoleDto,
  RoleResponseDto,
} from './dtos/role.dto.js';
import { RolesService } from './roles.service.js';
import { Notifier } from '../../notification/notifier.decorator.js';

@ApiTags('Sécurité - Rôles')
@Controller('roles')
@UseGuards(SessionAuthGuard, CsrfGuard, PermissionsGuard)
export class RolesController {
  constructor(private readonly roles: RolesService) {}

  @Get()
  @RequiertPermissions('roles.lire')
  @ApiOperation({ summary: 'Lister les rôles métier' })
  @ApiOkResponse({ type: RoleResponseDto, isArray: true })
  lister(): Promise<RoleResponseDto[]> {
    return this.roles.lister();
  }

  @Get(':id')
  @RequiertPermissions('roles.lire')
  @ApiOperation({ summary: 'Consulter un rôle et ses permissions' })
  @ApiOkResponse({ type: RoleResponseDto })
  obtenir(@Param('id', ParseIntPipe) id: number): Promise<RoleResponseDto> {
    return this.roles.obtenir(id);
  }

  @Post()
  @Notifier('ROLE_CREE')
  @RequiertPermissions('roles.creer')
  @ApiOperation({ summary: 'Créer un rôle métier' })
  @ApiCreatedResponse({ type: RoleResponseDto })
  creer(@Body() donnees: CreerRoleDto): Promise<RoleResponseDto> {
    return this.roles.creer(donnees);
  }

  @Patch(':id')
  @Notifier('ROLE_MODIFIE')
  @RequiertPermissions('roles.modifier')
  @ApiOperation({ summary: 'Modifier un rôle métier' })
  @ApiOkResponse({ type: RoleResponseDto })
  modifier(
    @Param('id', ParseIntPipe) id: number,
    @Body() donnees: ModifierRoleDto,
  ): Promise<RoleResponseDto> {
    return this.roles.modifier(id, donnees);
  }

  @Put(':id/permissions')
  @Notifier('ROLE_MODIFIE')
  @RequiertPermissions('roles.permissions.gerer')
  @ApiOperation({ summary: 'Définir les permissions d’un rôle' })
  @ApiOkResponse({ type: RoleResponseDto })
  definirPermissions(
    @Param('id', ParseIntPipe) id: number,
    @Body() donnees: DefinirPermissionsRoleDto,
  ): Promise<RoleResponseDto> {
    return this.roles.definirPermissions(id, donnees);
  }

  @Delete(':id')
  @Notifier('ROLE_SUPPRIME')
  @RequiertPermissions('roles.supprimer')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Supprimer un rôle non attribué' })
  @ApiNoContentResponse()
  async supprimer(@Param('id', ParseIntPipe) id: number): Promise<void> {
    await this.roles.supprimer(id);
  }
}
