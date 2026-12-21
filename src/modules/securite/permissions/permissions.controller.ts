import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CsrfGuard } from '../../auth/guards/csrf.guard.js';
import { RequiertPermissions } from '../authorization/require-permissions.decorator.js';
import { PermissionResponseDto } from '../dtos/securite.dto.js';
import { PermissionsService } from './permissions.service.js';

/** Consultation du catalogue de permissions. */
@ApiTags('Sécurité - Permissions')
@Controller('permissions')
@UseGuards(CsrfGuard)
export class PermissionsController {
  constructor(private readonly permissions: PermissionsService) {}

  /** Liste les permissions du catalogue, triées par module puis par code. */
  @Get()
  @RequiertPermissions('permissions.lire')
  @ApiOperation({ summary: 'Lister le catalogue de permissions' })
  @ApiOkResponse({ type: PermissionResponseDto, isArray: true })
  lister(): Promise<PermissionResponseDto[]> {
    return this.permissions.lister();
  }
}
