import {
  CanActivate,
  ExecutionContext,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { RequeteAuthentifiee } from '../auth.types.js';
import { CsrfGuard } from './csrf.guard.js';

const METHODES_LECTURE = new Set(['GET', 'HEAD', 'OPTIONS']);
const MUTATION_PUBLIQUE = 'auth:mutationPublique';

/** Exempte une route de mutation de l'authentification (ex. webhook signé). */
export const MutationPublique = () => SetMetadata(MUTATION_PUBLIQUE, true);

/**
 * Guard global : toute route de mutation exige un utilisateur authentifié
 * (dont l'identifiant alimente l'audit) et un jeton CSRF valide.
 * Les lectures restent régies par les guards de chaque contrôleur.
 */
@Injectable()
export class MutationAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly csrf: CsrfGuard,
  ) {}

  /**
   * Laisse passer les lectures et les routes `@MutationPublique()` ; sinon exige une
   * session puis délègue la vérification CSRF à `CsrfGuard`.
   *
   * @param contexte - Contexte d'exécution Nest.
   * @throws UnauthorizedException si la mutation n'est pas authentifiée.
   * @throws ForbiddenException si le jeton CSRF est invalide.
   */
  canActivate(contexte: ExecutionContext): boolean {
    if (contexte.getType() !== 'http') return true;
    const requete = contexte
      .switchToHttp()
      .getRequest<RequeteAuthentifiee>();
    if (METHODES_LECTURE.has(requete.method.toUpperCase())) return true;

    const publique = this.reflector.getAllAndOverride<boolean>(
      MUTATION_PUBLIQUE,
      [contexte.getHandler(), contexte.getClass()],
    );
    if (publique === true) return true;

    if (requete.auth === undefined) {
      throw new UnauthorizedException('Authentification requise.');
    }
    return this.csrf.canActivate(contexte);
  }
}
