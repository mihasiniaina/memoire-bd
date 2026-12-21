import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { RequeteAuthentifiee } from '../auth.types.js';
import { ROUTE_PUBLIQUE } from '../decorators/route-publique.decorator.js';

/**
 * Guard global (verrou par défaut) : toute route HTTP exige une requête
 * authentifiée, sauf celles marquées `@RoutePublique()`. La vérification des
 * jetons est faite en amont par `TokenAuthMiddleware`, qui renseigne `req.auth`.
 */
@Injectable()
export class SessionAuthGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  /**
   * Autorise la route si elle est publique ou si `req.auth` est renseigné.
   *
   * @param contexte - Contexte d'exécution Nest.
   * @throws UnauthorizedException si la session est absente, expirée ou invalide.
   */
  canActivate(contexte: ExecutionContext): boolean {
    if (contexte.getType() !== 'http') return true;
    const publique = this.reflector.getAllAndOverride<boolean>(ROUTE_PUBLIQUE, [
      contexte.getHandler(),
      contexte.getClass(),
    ]);
    if (publique === true) return true;
    const requete = contexte
      .switchToHttp()
      .getRequest<RequeteAuthentifiee>();
    if (requete.auth === undefined) {
      throw new UnauthorizedException('Session absente, expirée ou invalide.');
    }
    return true;
  }
}
