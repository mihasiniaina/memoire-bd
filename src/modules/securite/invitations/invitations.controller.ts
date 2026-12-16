import {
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
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CsrfGuard } from '../../auth/guards/csrf.guard.js';
import { SessionAuthGuard } from '../../auth/guards/session-auth.guard.js';
import { PermissionsGuard } from '../authorization/permissions.guard.js';
import { RequiertPermissions } from '../authorization/require-permissions.decorator.js';
import {
  FiltresInvitationsDto,
  InvitationResponseDto,
} from './dtos/invitation.dto.js';
import { InvitationsService } from './invitations.service.js';
import { Notifier } from '../../notification/notifier.decorator.js';

@ApiTags('Sécurité - Invitations')
@Controller('invitations')
@UseGuards(SessionAuthGuard, CsrfGuard, PermissionsGuard)
export class InvitationsController {
  constructor(private readonly invitations: InvitationsService) {}

  @Get()
  @RequiertPermissions('invitations.lire')
  @ApiOperation({ summary: 'Lister les invitations' })
  @ApiOkResponse({ type: InvitationResponseDto, isArray: true })
  lister(
    @Query() filtres: FiltresInvitationsDto,
  ): Promise<InvitationResponseDto[]> {
    return this.invitations.lister(filtres);
  }

  @Post(':id/renvoyer')
  @Notifier('INVITATION_RENVOYEE')
  @RequiertPermissions('utilisateurs.inviter')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Renvoyer l’e-mail d’invitation' })
  @ApiOkResponse({ type: InvitationResponseDto })
  renvoyer(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<InvitationResponseDto> {
    return this.invitations.renvoyer(id);
  }

  @Post(':id/annuler')
  @Notifier('INVITATION_ANNULEE')
  @RequiertPermissions('utilisateurs.inviter')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Annuler une invitation non acceptée' })
  @ApiOkResponse({ type: InvitationResponseDto })
  annuler(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<InvitationResponseDto> {
    return this.invitations.annuler(id);
  }
}
