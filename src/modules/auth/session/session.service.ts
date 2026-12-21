import {
  BadGatewayException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import type {
  TokenEndpointResponse,
  TokenEndpointResponseHelpers,
} from 'openid-client';
import type { SessionModel } from '../../../generated/prisma/models.js';
import { env } from '../../../common/settings/env.validator.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { AuthorizationService } from '../../securite/authorization/authorization.service.js';
import type { AuthContext } from '../auth.types.js';
import { TokenCipherService } from '../crypto/token-cipher.service.js';
import { KeycloakOidcService } from '../keycloak/keycloak-oidc.service.js';
import {
  JetonInvalideException,
  TokenVerifierService,
  type JetonAccesVerifie,
} from '../keycloak/token-verifier.service.js';

/** Marge avant expiration à partir de laquelle on rafraîchit de façon proactive. */
const MARGE_RAFRAICHISSEMENT_MS = 60_000;

/** Réponse du point de terminaison de jetons de Keycloak. */
export type ReponseJetons = TokenEndpointResponse &
  TokenEndpointResponseHelpers;

/** Jetons et durées de vie à stocker dans la session. */
export interface JetonsSession {
  accessToken: string;
  refreshToken: string;
  idToken?: string;
  expiresIn: number;
  refreshExpiresIn?: number;
}

/** Résultat de la création : cookie opaque, jeton CSRF et identifiant haché. */
export interface SessionCreee {
  cookie: string;
  csrfToken: string;
  sessionId: string;
}

/** Jetons déchiffrés nécessaires à la déconnexion. */
export interface SessionDeconnexion {
  id: string;
  utilisateurId: number;
  refreshToken?: string;
  idToken?: string;
}

/**
 * Sessions BFF côté serveur : jetons Keycloak chiffrés en base, cookie opaque
 * côté navigateur (stocké haché), expirations d'inactivité et absolue.
 */
@Injectable()
export class SessionService {
  private readonly logger = new Logger(SessionService.name);
  /**
   * Rafraîchissements en cours par session. Keycloak fait tourner le refresh
   * token à chaque usage : deux rafraîchissements concurrents feraient
   * réutiliser un jeton déjà consommé et révoqueraient la session.
   */
  private readonly rafraichissementsEnCours = new Map<
    string,
    Promise<SessionModel | null>
  >();

  constructor(
    private readonly prisma: PrismaService,
    private readonly chiffrement: TokenCipherService,
    private readonly keycloak: KeycloakOidcService,
    private readonly authorization: AuthorizationService,
    private readonly verificateur: TokenVerifierService,
  ) {}

  /** Crée une session serveur et retourne le cookie opaque et le jeton CSRF. */
  async creerSession(
    utilisateurId: number,
    keycloakSub: string,
    jetons: JetonsSession,
  ): Promise<SessionCreee> {
    if (jetons.refreshToken.length === 0) {
      throw new BadGatewayException(
        'Keycloak n’a pas retourné de jeton de rafraîchissement.',
      );
    }
    await this.verificateur.verifierJetonAcces(jetons.accessToken, keycloakSub);

    const cookie = this.chiffrement.genererJeton();
    const csrfToken = this.chiffrement.genererJeton();
    const maintenant = Date.now();
    const expirationAbsolue = new Date(
      maintenant + env.SESSION_ABSOLUTE_TTL_SECONDS * 1000,
    );
    const refreshExpireLe = new Date(
      maintenant +
        (jetons.refreshExpiresIn ?? env.SESSION_IDLE_TTL_SECONDS) * 1000,
    );
    const inactiviteExpireLe = this.calculerInactivite(
      maintenant,
      refreshExpireLe,
      expirationAbsolue,
    );

    await this.prisma.session.create({
      data: {
        id: this.chiffrement.hacher(cookie),
        keycloakSub,
        accessTokenChiffre: this.chiffrement.chiffrer(jetons.accessToken),
        refreshTokenChiffre: this.chiffrement.chiffrer(jetons.refreshToken),
        idTokenChiffre:
          jetons.idToken === undefined
            ? null
            : this.chiffrement.chiffrer(jetons.idToken),
        csrfTokenChiffre: this.chiffrement.chiffrer(csrfToken),
        accessExpireLe: new Date(maintenant + jetons.expiresIn * 1000),
        refreshExpireLe,
        inactiviteExpireLe,
        expirationAbsolue,
        derniereActiviteLe: new Date(maintenant),
        utilisateurId,
      },
    });

    return { cookie, csrfToken, sessionId: this.chiffrement.hacher(cookie) };
  }

  /** Charge et valide une session, en rafraîchissant les jetons si nécessaire. */
  async obtenirContexte(cookie: string): Promise<AuthContext | null> {
    const session = await this.trouverSession(cookie);
    if (session === null) return null;

    const sessionValide = await this.validerEtRafraichir(session);
    if (sessionValide === null) return null;

    const verifiee = await this.verifierJetonSession(sessionValide);
    if (verifiee === null) return null;

    const contexte = await this.construireContexte(
      verifiee.session,
      verifiee.jeton,
    );
    if (contexte === null) return null;

    await this.mettreAJourActivite(verifiee.session);
    return contexte;
  }

  /** Force un rafraîchissement même si le jeton d'accès est encore valide. */
  async rafraichirMaintenant(cookie: string): Promise<AuthContext | null> {
    const session = await this.trouverSession(cookie);
    if (session === null) return null;

    const sessionValide = await this.validerSession(session);
    if (sessionValide === null) return null;

    const rafraichie = await this.rafraichirSession(sessionValide);
    if (rafraichie === null) return null;

    const verifiee = await this.verifierJetonSession(rafraichie, false);
    if (verifiee === null) return null;

    const contexte = await this.construireContexte(
      verifiee.session,
      verifiee.jeton,
    );
    if (contexte === null) return null;

    await this.mettreAJourActivite(verifiee.session);
    return contexte;
  }

  /** Retourne les jetons nécessaires à la déconnexion, avant révocation locale. */
  async obtenirSessionPourDeconnexion(
    cookie: string,
  ): Promise<SessionDeconnexion | null> {
    const session = await this.trouverSession(cookie);
    if (session === null) return null;

    let refreshToken: string | undefined;
    let idToken: string | undefined;
    try {
      refreshToken = this.chiffrement.dechiffrer(
        session.refreshTokenChiffre,
      );
      if (session.idTokenChiffre !== null) {
        idToken = this.chiffrement.dechiffrer(session.idTokenChiffre);
      }
    } catch {
      this.logger.warn(
        `Jetons illisibles pour la session ${session.id}; déconnexion locale uniquement.`,
      );
    }
    return {
      id: session.id,
      utilisateurId: session.utilisateurId,
      refreshToken,
      idToken,
    };
  }

  /** Révoque la session si elle ne l'est pas déjà. */
  async revoquerSession(sessionId: string): Promise<void> {
    await this.prisma.session.updateMany({
      where: { id: sessionId, revoqueeLe: null },
      data: { revoqueeLe: new Date(), inactiviteExpireLe: new Date() },
    });
  }

  /** Révoque toutes les sessions actives de l'utilisateur. */
  async revoquerToutesSessions(utilisateurId: number): Promise<void> {
    await this.prisma.session.updateMany({
      where: { utilisateurId, revoqueeLe: null },
      data: { revoqueeLe: new Date(), inactiviteExpireLe: new Date() },
    });
  }

  /** Construit les jetons de session à partir de la réponse Keycloak. */
  depuisReponse(
    jetons: ReponseJetons,
    ancienneSession?: SessionModel,
  ): JetonsSession {
    const refreshToken =
      jetons.refresh_token ??
      (ancienneSession === undefined
        ? undefined
        : this.chiffrement.dechiffrer(ancienneSession.refreshTokenChiffre));
    if (refreshToken === undefined) {
      throw new BadGatewayException(
        'Keycloak n’a pas retourné de jeton de rafraîchissement.',
      );
    }

    const expiresIn =
      typeof jetons.expires_in === 'number' ? jetons.expires_in : 1800;
    const refreshExpiresInBrut = (
      jetons as unknown as Record<string, unknown>
    ).refresh_expires_in;
    const refreshExpiresIn =
      typeof refreshExpiresInBrut === 'number'
        ? refreshExpiresInBrut
        : undefined;

    return {
      accessToken: jetons.access_token,
      refreshToken,
      idToken: jetons.id_token,
      expiresIn,
      refreshExpiresIn,
    };
  }

  /** Retrouve la session par l'empreinte du cookie. */
  private async trouverSession(cookie: string): Promise<SessionModel | null> {
    if (cookie.length === 0) return null;
    return this.prisma.session.findUnique({
      where: { id: this.chiffrement.hacher(cookie) },
    });
  }

  /** Valide la session puis la rafraîchit si le jeton d'accès expire dans moins d'une minute. */
  private async validerEtRafraichir(
    session: SessionModel,
  ): Promise<SessionModel | null> {
    const valide = await this.validerSession(session);
    if (valide === null) return null;

    if (
      valide.accessExpireLe.getTime() <=
      Date.now() + MARGE_RAFRAICHISSEMENT_MS
    ) {
      return this.rafraichirSession(valide);
    }
    return valide;
  }

  /** Révoque et écarte une session révoquée ou expirée (absolue ou inactivité). */
  private async validerSession(
    session: SessionModel,
  ): Promise<SessionModel | null> {
    const maintenant = Date.now();
    if (
      session.revoqueeLe !== null ||
      session.expirationAbsolue.getTime() <= maintenant ||
      session.inactiviteExpireLe.getTime() <= maintenant
    ) {
      await this.revoquerSession(session.id);
      return null;
    }
    return session;
  }

  /**
   * Vérifie le jeton d'accès de la session (signature, émetteur, client,
   * sujet, expiration). Un jeton expiré malgré l'horodatage local déclenche
   * un unique rafraîchissement ; tout autre rejet révoque la session.
   */
  private async verifierJetonSession(
    session: SessionModel,
    reessayer = true,
  ): Promise<{ session: SessionModel; jeton: JetonAccesVerifie } | null> {
    let accessToken: string;
    try {
      accessToken = this.chiffrement.dechiffrer(session.accessTokenChiffre);
    } catch {
      await this.revoquerSession(session.id);
      return null;
    }

    try {
      const jeton = await this.verificateur.verifierJetonAcces(
        accessToken,
        session.keycloakSub,
      );
      return { session, jeton };
    } catch (erreur: unknown) {
      if (!(erreur instanceof JetonInvalideException)) throw erreur;
      if (reessayer) {
        const rafraichie = await this.rafraichirSession(session);
        return rafraichie === null
          ? null
          : this.verifierJetonSession(rafraichie, false);
      }
      this.logger.warn(
        `Jeton d’accès rejeté pour la session ${session.id}: ${erreur.message}`,
      );
      await this.revoquerSession(session.id);
      return null;
    }
  }

  /** Mutualise les rafraîchissements concurrents d'une même session. */
  private rafraichirSession(
    session: SessionModel,
  ): Promise<SessionModel | null> {
    const enCours = this.rafraichissementsEnCours.get(session.id);
    if (enCours !== undefined) return enCours;

    const promesse = this.executerRafraichissement(session).finally(() => {
      this.rafraichissementsEnCours.delete(session.id);
    });
    this.rafraichissementsEnCours.set(session.id, promesse);
    return promesse;
  }

  /**
   * Rafraîchit les jetons auprès de Keycloak et les enregistre. Réutilise la session
   * si une autre requête vient de la rafraîchir. Une réponse 401 révoque la session ;
   * une panne de Keycloak (502) est relancée sans révoquer.
   */
  private async executerRafraichissement(
    session: SessionModel,
  ): Promise<SessionModel | null> {
    // Une autre requête a pu rafraîchir la session entre-temps.
    const actuelle = await this.prisma.session.findUnique({
      where: { id: session.id },
    });
    if (actuelle === null || actuelle.revoqueeLe !== null) return null;
    if (
      actuelle.refreshTokenChiffre !== session.refreshTokenChiffre &&
      actuelle.accessExpireLe.getTime() > Date.now() + MARGE_RAFRAICHISSEMENT_MS
    ) {
      return actuelle;
    }
    session = actuelle;

    let refreshToken: string;
    try {
      refreshToken = this.chiffrement.dechiffrer(
        session.refreshTokenChiffre,
      );
    } catch {
      await this.revoquerSession(session.id);
      return null;
    }

    try {
      const reponse = await this.keycloak.rafraichir(refreshToken);
      const jetons = this.depuisReponse(reponse, session);
      await this.verificateur.verifierJetonAcces(
        jetons.accessToken,
        session.keycloakSub,
      );
      const maintenant = Date.now();
      const refreshExpireLe = new Date(
        maintenant +
          (jetons.refreshExpiresIn ?? env.SESSION_IDLE_TTL_SECONDS) * 1000,
      );
      const inactiviteExpireLe = this.calculerInactivite(
        maintenant,
        refreshExpireLe,
        session.expirationAbsolue,
      );
      return await this.prisma.session.update({
        where: { id: session.id },
        data: {
          accessTokenChiffre: this.chiffrement.chiffrer(jetons.accessToken),
          refreshTokenChiffre: this.chiffrement.chiffrer(jetons.refreshToken),
          idTokenChiffre:
            jetons.idToken === undefined
              ? session.idTokenChiffre
              : this.chiffrement.chiffrer(jetons.idToken),
          accessExpireLe: new Date(
            maintenant + Math.max(jetons.expiresIn, 1) * 1000,
          ),
          refreshExpireLe,
          inactiviteExpireLe,
          derniereActiviteLe: new Date(maintenant),
        },
      });
    } catch (erreur: unknown) {
      // invalid_grant ou jeton rejeté : la session est morte. Une panne de
      // Keycloak (502) remonte sans révoquer, la session reste réessayable.
      if (!(erreur instanceof UnauthorizedException)) throw erreur;
      this.logger.warn(
        `Rafraîchissement de session refusé: ${erreur.message}`,
      );
      await this.revoquerSession(session.id);
      return null;
    }
  }

  /** Charge l'utilisateur et le jeton CSRF ; révoque la session si l'utilisateur est inactif ou absent. */
  private async construireContexte(
    session: SessionModel,
    jeton: JetonAccesVerifie,
  ): Promise<AuthContext | null> {
    const utilisateur = await this.authorization.chargerUtilisateurAuthentifie(
      session.utilisateurId,
    );
    if (utilisateur === null || !utilisateur.actif) {
      await this.revoquerSession(session.id);
      return null;
    }

    let csrfToken: string;
    try {
      csrfToken = this.chiffrement.dechiffrer(session.csrfTokenChiffre);
    } catch {
      await this.revoquerSession(session.id);
      return null;
    }

    return { sessionId: session.id, utilisateur, csrfToken, jeton };
  }

  /** Repousse l'expiration d'inactivité si elle avance. */
  private async mettreAJourActivite(session: SessionModel): Promise<void> {
    const maintenant = Date.now();
    const nouvelleInactivite = this.calculerInactivite(
      maintenant,
      session.refreshExpireLe,
      session.expirationAbsolue,
    );
    if (
      nouvelleInactivite.getTime() > session.inactiviteExpireLe.getTime()
    ) {
      await this.prisma.session.update({
        where: { id: session.id },
        data: {
          inactiviteExpireLe: nouvelleInactivite,
          derniereActiviteLe: new Date(maintenant),
        },
      });
    }
  }

  /** Expiration d'inactivité : la plus proche entre le délai d'inactivité, l'expiration absolue et celle du refresh token. */
  private calculerInactivite(
    maintenant: number,
    refreshExpireLe: Date | null,
    expirationAbsolue: Date,
  ): Date {
    const candidats = [
      maintenant + env.SESSION_IDLE_TTL_SECONDS * 1000,
      expirationAbsolue.getTime(),
      refreshExpireLe?.getTime() ?? Number.POSITIVE_INFINITY,
    ];
    return new Date(Math.min(...candidats));
  }
}
