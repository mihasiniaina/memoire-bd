import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { RequeteAuthentifiee } from '../auth.types.js';

/**
 * Exige une requête authentifiée. La vérification des jetons est faite en
 * amont par `TokenAuthMiddleware`, qui renseigne `req.auth`.
 */
@Injectable()
export class SessionAuthGuard implements CanActivate {
  canActivate(contexte: ExecutionContext): boolean {
    const requete = contexte
      .switchToHttp()
      .getRequest<RequeteAuthentifiee>();
    if (requete.auth === undefined) {
      throw new UnauthorizedException('Session absente, expirée ou invalide.');
    }
    return true;
  }
}
