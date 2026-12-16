import {
  Controller,
  Get,
  Header,
  Headers,
  Sse,
  UseGuards,
  type MessageEvent,
} from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Observable } from 'rxjs';
import { AuthCourante } from '../auth/decorators/auth-courante.decorator.js';
import type { AuthContext } from '../auth/auth.types.js';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard.js';
import { FluxNotificationsService } from './flux-notifications.service.js';

@ApiTags('notifications')
@Controller('notifications')
@UseGuards(SessionAuthGuard)
export class FluxNotificationsController {
  constructor(private readonly flux: FluxNotificationsService) {}

  /**
   * Flux Server-Sent Events des notifications de l'utilisateur connecté,
   * authentifié par le cookie de session. Événements : `notification`
   * (id = id de la notification) et `ping`.
   */
  @Get('flux')
  @Sse()
  @Header('X-Accel-Buffering', 'no')
  @ApiOperation({ summary: 'Flux temps réel des notifications (SSE)' })
  @ApiOkResponse({ description: 'Flux text/event-stream.' })
  ouvrir(
    @AuthCourante() auth: AuthContext,
    @Headers('last-event-id') dernierId?: string,
  ): Observable<MessageEvent> {
    return this.flux.ouvrir({
      utilisateurId: auth.utilisateur.id,
      sessionId: auth.sessionId,
      dernierId,
    });
  }
}
