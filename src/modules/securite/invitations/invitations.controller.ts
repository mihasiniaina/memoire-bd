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
import { RequiertPermissions } from '../authorization/require-permissions.decorator.js';
import {
  FiltresInvitationsDto,
  InvitationResponseDto,
} from './dtos/invitation.dto.js';
import { InvitationsService } from './invitations.service.js';
import { Notifier } from '../../notification/notifier.decorator.js';

/** Suivi des invitations envoyées aux nouveaux utilisateurs. */
@ApiTags('Sécurité - Invitations')
@Controller('invitations')
@UseGuards(CsrfGuard)
export class InvitationsController {
  constructor(private readonly invitations: InvitationsService) {}

  /**
   * Liste les invitations, après avoir marqué celles qui ont expiré.
   *
   * @param filtres - Statut et partie de l'e-mail.
   */
  @Get()
  @RequiertPermissions('invitations.lire')
  @ApiOperation({ summary: 'Lister les invitations' })
  @ApiOkResponse({ type: InvitationResponseDto, isArray: true })
  lister(
    @Query() filtres: FiltresInvitationsDto,
  ): Promise<InvitationResponseDto[]> {
    return this.invitations.lister(filtres);
  }

  /**
   * Renvoie l'e-mail d'invitation et repousse son expiration.
   *
   * @param id - Identifiant de l'invitation.
   */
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

  /**
   * Annule une invitation non acceptée.
   *
   * @param id - Identifiant de l'invitation.
   */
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
