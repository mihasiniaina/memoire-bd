import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { SessionAuthGuard } from '../../auth/guards/session-auth.guard.js';
import { CsrfGuard } from '../../auth/guards/csrf.guard.js';
import { PermissionsGuard } from '../authorization/permissions.guard.js';
import { RequiertPermissions } from '../authorization/require-permissions.decorator.js';
import { PermissionResponseDto } from '../dtos/securite.dto.js';
import { PermissionsService } from './permissions.service.js';

@ApiTags('Sécurité - Permissions')
@Controller('permissions')
@UseGuards(SessionAuthGuard, CsrfGuard, PermissionsGuard)
export class PermissionsController {
  constructor(private readonly permissions: PermissionsService) {}

  @Get()
  @RequiertPermissions('permissions.lire')
  @ApiOperation({ summary: 'Lister le catalogue de permissions' })
  @ApiOkResponse({ type: PermissionResponseDto, isArray: true })
  lister(): Promise<PermissionResponseDto[]> {
    return this.permissions.lister();
  }
}
