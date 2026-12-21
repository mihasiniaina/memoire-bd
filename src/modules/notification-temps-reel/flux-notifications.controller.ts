import {
  Controller,
  Get,
  Header,
  Headers,
  Sse,
  type MessageEvent,
} from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Observable } from 'rxjs';
import { AuthCourante } from '../auth/decorators/auth-courante.decorator.js';
import type { AuthContext } from '../auth/auth.types.js';
import { FluxNotificationsService } from './flux-notifications.service.js';

/** Flux SSE des notifications de l'utilisateur connecté. */
@ApiTags('notifications')
@Controller('notifications')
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
