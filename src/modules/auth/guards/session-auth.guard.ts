import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Response } from 'express';
import { env } from '../../../common/settings/env.validator.js';
import type { RequeteAuthentifiee } from '../auth.types.js';
import { lireCookie, effacerCookieSession } from '../session/cookie.util.js';
import { SessionService } from '../session/session.service.js';

@Injectable()
export class SessionAuthGuard implements CanActivate {
  constructor(private readonly sessions: SessionService) {}

  async canActivate(contexte: ExecutionContext): Promise<boolean> {
    const requete = contexte
      .switchToHttp()
      .getRequest<RequeteAuthentifiee>();
    const reponse = contexte.switchToHttp().getResponse<Response>();
    const cookie = lireCookie(requete, env.SESSION_COOKIE_NAME);
    if (cookie === undefined) {
      throw new UnauthorizedException('Session absente.');
    }

    const authentification = await this.sessions.obtenirContexte(cookie);
    if (authentification === null) {
      effacerCookieSession(reponse);
      throw new UnauthorizedException('Session expirée ou invalide.');
    }

    requete.auth = authentification;
    return true;
  }
}
