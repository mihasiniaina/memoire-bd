import {
  BadRequestException,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Logger,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { env } from '../../common/settings/env.validator.js';
import { ActionMetier } from '../../infrastructure/journalisation/action-metier.decorator.js';
import { AuthService } from './auth.service.js';
import { PAGE_CONNEXION_FRONTEND } from './redirection-frontend.js';
import { AuthCourante } from './decorators/auth-courante.decorator.js';
import type { AuthContext } from './auth.types.js';
import {
  AuthMeDto,
  ConnexionUrlDto,
  CsrfResponseDto,
  DeconnexionResponseDto,
} from './dtos/auth.dto.js';
import { CsrfGuard } from './guards/csrf.guard.js';
import { estPermissionCode } from '../securite/permissions/permission-codes.js';
import { RoutePublique } from './decorators/route-publique.decorator.js';
import {
  COOKIE_TRANSACTION_CONNEXION,
  effacerCookieSession,
  effacerCookieTransaction,
  ecrireCookieSession,
  lireCookie,
  optionsCookieTransaction,
} from './session/cookie.util.js';
import { SansNotification } from '../notification/notifier.decorator.js';

/** Routes d'authentification du BFF : connexion OIDC, session, CSRF et déconnexion. */
@ApiTags('Authentification')
@Controller('auth')
export class AuthController {
  private readonly logger = new Logger(AuthController.name);

  constructor(private readonly auth: AuthService) {}

  /**
   * Démarre la connexion : pose le cookie de transaction puis redirige vers Keycloak.
   *
   * @param retour - Chemin interne du front où revenir après connexion.
   * @param reponse - Réponse Express, pour le cookie et la redirection.
   */
  @Get('connexion')
  @RoutePublique()
  @ApiOperation({
    summary: 'Démarrer la connexion OAuth2 Authorization Code + PKCE',
  })
  @ApiQuery({ name: 'retour', required: false, type: String })
  async connexion(
    @Query('retour') retour: string | undefined,
    @Res() reponse: Response,
  ): Promise<void> {
    const { url, cookieTransaction } =
      await this.auth.demarrerConnexion(retour);
    reponse.cookie(
      COOKIE_TRANSACTION_CONNEXION,
      cookieTransaction,
      optionsCookieTransaction(),
    );
    reponse.redirect(url);
  }

  /**
   * Variante sans redirection : pose le cookie de transaction et renvoie l'URL
   * Keycloak, que le front ouvre lui-même.
   *
   * @param retour - Chemin interne du front où revenir après connexion.
   */
  @Get('connexion-url')
  @RoutePublique()
  @ApiOperation({
    summary: 'Retourne l’URL de connexion et pose le cookie de transaction',
  })
  @ApiOkResponse({ type: ConnexionUrlDto })
  async connexionUrl(
    @Query('retour') retour: string | undefined,
    @Res({ passthrough: true }) reponse: Response,
  ): Promise<ConnexionUrlDto> {
    const { url, cookieTransaction } =
      await this.auth.demarrerConnexion(retour);
    reponse.cookie(
      COOKIE_TRANSACTION_CONNEXION,
      cookieTransaction,
      optionsCookieTransaction(),
    );
    return { url };
  }

  /**
   * Termine le callback OIDC : crée la session, pose son cookie et redirige vers
   * le front. Tout échec après lecture du cookie redirige vers la page de connexion
   * avec `?erreur=authentification`.
   *
   * @param reponse - Réponse Express, pour les cookies et la redirection.
   * @throws BadRequestException si le cookie de transaction est absent.
   */
  @Get('callback')
  @RoutePublique()
  @ApiOperation({ summary: 'Callback OIDC et création de la session BFF' })
  @ActionMetier('Connexion à l’application')
  async callback(
    @Res() reponse: Response,
    @Query() _query: Record<string, string>,
  ): Promise<void> {
    const cookieTransaction = lireCookie(
      reponse.req,
      COOKIE_TRANSACTION_CONNEXION,
    );
    if (cookieTransaction === undefined) {
      throw new BadRequestException(
        'La transaction de connexion est absente.',
      );
    }

    try {
      const urlCallback = new URL(
        reponse.req.originalUrl,
        env.APP_BASE_URL,
      );
      const resultat = await this.auth.terminerConnexion(
        cookieTransaction,
        urlCallback,
      );
      ecrireCookieSession(reponse, resultat.session.cookie);
      effacerCookieTransaction(reponse);
      reponse.redirect(resultat.redirectTo);
    } catch (erreur: unknown) {
      this.logger.warn(
        `Callback de connexion refusé: ${erreur instanceof Error ? erreur.message : String(erreur)}`,
      );
      effacerCookieTransaction(reponse);
      reponse.redirect(
        `${env.FRONTEND_BASE_URL}${PAGE_CONNEXION_FRONTEND}?erreur=authentification`,
      );
    }
  }

  /** Redirige vers le front une fois les actions Keycloak d'invitation terminées. */
  @Get('registration/complete')
  @RoutePublique()
  @ApiOperation({ summary: 'Retour après les actions Keycloak d’invitation' })
  finaliserInscription(@Res() reponse: Response): void {
    reponse.redirect(this.auth.finaliserInscription());
  }

  /** Renvoie l'utilisateur connecté, ses rôles, groupes, permissions et son jeton CSRF. */
  @Get('me')
  @ApiOperation({ summary: 'Retourne l’utilisateur et ses permissions' })
  @ApiOkResponse({ type: AuthMeDto })
  me(@AuthCourante() contexte: AuthContext): AuthMeDto {
    return this.reponseAuth(contexte);
  }

  /**
   * Force le rafraîchissement des jetons de la session puis renvoie l'utilisateur.
   *
   * @throws BadRequestException si le cookie de session est absent.
   * @throws UnauthorizedException si la session est expirée ou invalide.
   */
  @Post('rafraichir')
  @SansNotification()
  @UseGuards(CsrfGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Force le rafraîchissement de la session' })
  @ApiOkResponse({ type: AuthMeDto })
  async rafraichir(
    @Res({ passthrough: true }) reponse: Response,
  ): Promise<AuthMeDto> {
    const cookie = lireCookie(reponse.req, env.SESSION_COOKIE_NAME);
    if (cookie === undefined) {
      throw new BadRequestException('Session absente.');
    }
    const contexte = await this.auth.rafraichir(cookie);
    return this.reponseAuth(contexte);
  }

  /**
   * Révoque la session BFF et la session Keycloak, puis efface le cookie.
   *
   * @returns Un message et, si disponible, l'URL de déconnexion Keycloak.
   */
  @Post('deconnexion')
  @SansNotification()
  @UseGuards(CsrfGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Déconnecte la session BFF et la session Keycloak' })
  @ApiOkResponse({ type: DeconnexionResponseDto })
  async deconnexion(
    @Res({ passthrough: true }) reponse: Response,
  ): Promise<DeconnexionResponseDto> {
    const cookie = lireCookie(reponse.req, env.SESSION_COOKIE_NAME);
    const resultat =
      cookie === undefined
        ? { message: 'Aucune session active.' }
        : await this.auth.deconnexion(cookie);
    effacerCookieSession(reponse);
    return resultat;
  }

  /** Renvoie le jeton CSRF de la session courante. */
  @Get('csrf')
  @ApiOperation({ summary: 'Retourne le jeton CSRF de la session' })
  @ApiOkResponse({ type: CsrfResponseDto })
  csrf(@AuthCourante() contexte: AuthContext): CsrfResponseDto {
    return { csrfToken: contexte.csrfToken };
  }

  /** Construit la réponse `/auth/me` en ne gardant que les codes de permission connus. */
  private reponseAuth(contexte: AuthContext): AuthMeDto {
    const utilisateur = contexte.utilisateur;
    return {
      id: utilisateur.id,
      email: utilisateur.email,
      nom: utilisateur.nom,
      actif: utilisateur.actif,
      superAdmin: utilisateur.superAdmin,
      roles: utilisateur.roles,
      groupes: utilisateur.groupes,
      permissions: utilisateur.permissions.filter(estPermissionCode),
      csrfToken: contexte.csrfToken,
      inactiviteSecondes: env.SESSION_IDLE_TTL_SECONDS,
    };
  }
}
