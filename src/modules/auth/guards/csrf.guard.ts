import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { RequeteAuthentifiee } from '../auth.types.js';
import { TokenCipherService } from '../crypto/token-cipher.service.js';

const METHODES_SANS_CSRF = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Exige un en-tête `x-csrf-token` égal au jeton CSRF de la session pour toute méthode autre que GET, HEAD et OPTIONS. */
@Injectable()
export class CsrfGuard implements CanActivate {
  constructor(private readonly chiffrement: TokenCipherService) {}

  /**
   * Vérifie le jeton CSRF de la requête (comparaison en temps constant).
   *
   * @param contexte - Contexte d'exécution Nest.
   * @returns `true` si la requête est une lecture ou si le jeton est valide.
   * @throws UnauthorizedException si la requête n'est pas authentifiée.
   * @throws ForbiddenException si le jeton CSRF est absent ou invalide.
   */
  canActivate(contexte: ExecutionContext): boolean {
    const requete = contexte
      .switchToHttp()
      .getRequest<RequeteAuthentifiee>();
    if (METHODES_SANS_CSRF.has(requete.method.toUpperCase())) return true;

    const authentification = requete.auth;
    if (authentification === undefined) {
      throw new UnauthorizedException('Authentification requise.');
    }

    const jeton = requete.header('x-csrf-token');
    if (
      jeton === undefined ||
      !this.chiffrement.comparer(jeton, authentification.csrfToken)
    ) {
      throw new ForbiddenException('Jeton CSRF invalide ou absent.');
    }
    return true;
  }
}
