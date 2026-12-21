import { Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Response } from 'express';
import { env } from '../../../common/settings/env.validator.js';
import type { RequeteAuthentifiee } from '../auth.types.js';
import { effacerCookieSession, lireCookie } from '../session/cookie.util.js';
import { SessionService } from '../session/session.service.js';

/**
 * Résout l'identité de la requête à partir du cookie de session :
 * charge la session, rafraîchit les jetons si nécessaire, vérifie le jeton
 * d'accès Keycloak puis expose le contexte dans `req.auth`.
 *
 * Il n'interdit rien : une requête anonyme ou une session invalide continue
 * sans `req.auth`. Le refus est porté par `SessionAuthGuard` sur les routes
 * protégées, ce qui garde les routes publiques (connexion, callback) accessibles.
 */
@Injectable()
export class TokenAuthMiddleware implements NestMiddleware {
  constructor(private readonly sessions: SessionService) {}

  /**
   * Renseigne `req.auth` à partir du cookie de session ; efface le cookie si la
   * session n'est plus valide.
   *
   * @param requete - Requête entrante.
   * @param reponse - Réponse, pour effacer un cookie de session invalide.
   * @param suivant - Middleware suivant ; reçoit l'erreur si Keycloak est indisponible.
   */
  async use(
    requete: RequeteAuthentifiee,
    reponse: Response,
    suivant: NextFunction,
  ): Promise<void> {
    const cookie = lireCookie(requete, env.SESSION_COOKIE_NAME);
    if (cookie === undefined) return suivant();

    try {
      const contexte = await this.sessions.obtenirContexte(cookie);
      if (contexte === null) {
        effacerCookieSession(reponse);
      } else {
        requete.auth = contexte;
      }
      suivant();
    } catch (erreur: unknown) {
      // Indisponibilité de Keycloak : remonte au filtre d'exceptions (502).
      suivant(erreur);
    }
  }
}
