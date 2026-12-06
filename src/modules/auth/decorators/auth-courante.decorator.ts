import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type {
  AuthContext,
  RequeteAuthentifiee,
} from '../auth.types.js';

/** Injecte le contexte d'authentification construit par `SessionAuthGuard`. */
export const AuthCourante = createParamDecorator(
  (_donnees: unknown, contexte: ExecutionContext): AuthContext => {
    const requete = contexte
      .switchToHttp()
      .getRequest<RequeteAuthentifiee>();
    if (requete.auth === undefined) {
      throw new Error(
        'AuthCourante nécessite SessionAuthGuard sur la route.',
      );
    }
    return requete.auth;
  },
);
