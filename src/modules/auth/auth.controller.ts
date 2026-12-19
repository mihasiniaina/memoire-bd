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

@ApiTags('Authentification')
@Controller('auth')
export class AuthController {
  private readonly logger = new Logger(AuthController.name);

  constructor(private readonly auth: AuthService) {}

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

  @Get('callback')
  @RoutePublique()
  @ApiOperation({ summary: 'Callback OIDC et création de la session BFF' })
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

  @Get('registration/complete')
  @RoutePublique()
  @ApiOperation({ summary: 'Retour après les actions Keycloak d’invitation' })
  finaliserInscription(@Res() reponse: Response): void {
    reponse.redirect(this.auth.finaliserInscription());
  }

  @Get('me')
  @ApiOperation({ summary: 'Retourne l’utilisateur et ses permissions' })
  @ApiOkResponse({ type: AuthMeDto })
  me(@AuthCourante() contexte: AuthContext): AuthMeDto {
    return this.reponseAuth(contexte);
  }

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

  @Get('csrf')
  @ApiOperation({ summary: 'Retourne le jeton CSRF de la session' })
  @ApiOkResponse({ type: CsrfResponseDto })
  csrf(@AuthCourante() contexte: AuthContext): CsrfResponseDto {
    return { csrfToken: contexte.csrfToken };
  }

  private reponseAuth(contexte: AuthContext): AuthMeDto {
    const utilisateur = contexte.utilisateur;
    return {
      id: utilisateur.id,
      email: utilisateur.email,
      nom: utilisateur.nom,
      actif: utilisateur.actif,
      roles: utilisateur.roles,
      groupes: utilisateur.groupes,
      permissions: utilisateur.permissions.filter(estPermissionCode),
      csrfToken: contexte.csrfToken,
    };
  }
}
