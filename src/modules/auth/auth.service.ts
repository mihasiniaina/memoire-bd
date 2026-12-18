import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { EncryptJWT, jwtDecrypt } from 'jose';
import * as client from 'openid-client';
import { Prisma } from '../../generated/prisma/client.js';
import { env } from '../../common/settings/env.validator.js';
import { PrismaService } from '../../infrastructure/prisma/prisma.service.js';
import type { AuthContext } from './auth.types.js';
import { estGmail, MESSAGE_GMAIL } from '../../common/utils/gmail.js';
import { KeycloakOidcService } from './keycloak/keycloak-oidc.service.js';
import {
  SessionService,
  type SessionCreee,
} from './session/session.service.js';

/** Page d'accueil du front, qui gère les retours de Keycloak. */
export const PAGE_CONNEXION_FRONTEND = '/connexion';

interface TransactionConnexion {
  state: string;
  nonce: string;
  codeVerifier: string;
  returnTo?: string;
}

export interface ResultatConnexion {
  session: SessionCreee;
  redirectTo: string;
}

export interface ResultatDeconnexion {
  message: string;
  url?: string;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly cleJwe = new Uint8Array(
    Buffer.from(env.SESSION_ENCRYPTION_KEY, 'base64url'),
  );

  constructor(
    private readonly prisma: PrismaService,
    private readonly keycloak: KeycloakOidcService,
    private readonly sessions: SessionService,
  ) {}

  /**
   * Démarre le flux Authorization Code + PKCE S256. Le state, le nonce et le
   * code_verifier sont conservés dans un cookie chiffré à durée courte.
   */
  async demarrerConnexion(retour?: string): Promise<{
    url: string;
    cookieTransaction: string;
  }> {
    const state = client.randomState();
    const nonce = client.randomNonce();
    const codeVerifier = client.randomPKCECodeVerifier();
    const codeChallenge =
      await client.calculatePKCECodeChallenge(codeVerifier);

    const url = await this.keycloak.creerUrlAutorisation({
      state,
      nonce,
      codeChallenge,
    });

    const cookieTransaction = await this.chiffrerTransaction({
      state,
      nonce,
      codeVerifier,
      returnTo: this.normaliserRetour(retour),
    });

    return { url: url.toString(), cookieTransaction };
  }

  /** Finalise le callback OIDC, lie l'identité et crée la session BFF. */
  async terminerConnexion(
    cookieTransaction: string,
    urlCallback: URL,
  ): Promise<ResultatConnexion> {
    const transaction =
      await this.dechiffrerTransaction(cookieTransaction);

    const state = urlCallback.searchParams.get('state');
    if (state === null || state !== transaction.state) {
      throw new BadRequestException(
        'Le paramètre state du callback est invalide.',
      );
    }
    if (urlCallback.searchParams.has('error')) {
      throw new UnauthorizedException(
        'La connexion a été refusée par le fournisseur d’identité.',
      );
    }

    const jetons = await this.keycloak.echangerCode(urlCallback, {
      state: transaction.state,
      nonce: transaction.nonce,
      codeVerifier: transaction.codeVerifier,
    });
    const identite = this.keycloak.extraireIdentite(jetons.claims());
    const utilisateur = await this.trouverOuLierUtilisateur(identite);

    const session = await this.sessions.creerSession(
      utilisateur.id,
      identite.sub,
      this.sessions.depuisReponse(jetons),
    );

    if (identite.email !== undefined) {
      await this.prisma.invitation.updateMany({
        where: {
          email: identite.email,
          statut: { in: ['EN_ATTENTE', 'ENVOYEE'] },
        },
        data: { statut: 'ACCEPTEE', accepteeLe: new Date() },
      });
    }

    return {
      session,
      redirectTo: this.construireUrlFrontend(transaction.returnTo),
    };
  }

  async rafraichir(cookie: string): Promise<AuthContext> {
    const contexte = await this.sessions.rafraichirMaintenant(cookie);
    if (contexte === null) {
      throw new UnauthorizedException('Session expirée ou invalide.');
    }
    return contexte;
  }

  async deconnexion(cookie: string): Promise<ResultatDeconnexion> {
    const session =
      await this.sessions.obtenirSessionPourDeconnexion(cookie);
    if (session === null) {
      return { message: 'Aucune session active.' };
    }

    if (session.refreshToken !== undefined) {
      await this.keycloak.revoquer(session.refreshToken);
    }

    let url: string | undefined;
    try {
      url = await this.keycloak.construireUrlDeconnexion(session.idToken);
    } catch (erreur: unknown) {
      this.logger.warn(
        `URL de déconnexion Keycloak indisponible: ${erreur instanceof Error ? erreur.message : String(erreur)}`,
      );
    }

    await this.sessions.revoquerSession(session.id);
    return { message: 'Déconnexion effectuée.', ...(url ? { url } : {}) };
  }

  finaliserInscription(): string {
    return `${env.FRONTEND_BASE_URL}/?inscription=terminee`;
  }

  private async trouverOuLierUtilisateur(identite: {
    sub: string;
    email?: string;
    nom?: string;
    emailVerifie?: boolean;
  }) {
    const parKeycloak = await this.prisma.utilisateur.findUnique({
      where: { keycloakId: identite.sub },
    });
    if (parKeycloak !== null) {
      if (!parKeycloak.actif) {
        throw new ForbiddenException('Ce compte est désactivé.');
      }
      return parKeycloak;
    }

    if (identite.email === undefined) {
      throw new ForbiddenException(
        'Aucune adresse e-mail n’est associée à cette identité.',
      );
    }

    if (!estGmail(identite.email)) {
      throw new ForbiddenException(MESSAGE_GMAIL);
    }

    const parEmail = await this.prisma.utilisateur.findUnique({
      where: { email: identite.email },
    });
    if (parEmail === null) {
      throw new ForbiddenException(
        'Ce compte n’a pas été provisionné. Contactez un administrateur.',
      );
    }
    if (!parEmail.actif) {
      throw new ForbiddenException('Ce compte est désactivé.');
    }
    if (
      parEmail.keycloakId !== null &&
      parEmail.keycloakId !== identite.sub
    ) {
      throw new ForbiddenException(
        'Cette adresse e-mail est déjà liée à une autre identité.',
      );
    }
    if (parEmail.keycloakId === null && identite.emailVerifie !== true) {
      throw new ForbiddenException(
        'L’adresse e-mail doit être vérifiée avant la première connexion.',
      );
    }

    try {
      return await this.prisma.utilisateur.update({
        where: { id: parEmail.id },
        data: { keycloakId: identite.sub, email: identite.email },
      });
    } catch (erreur: unknown) {
      if (
        erreur instanceof Prisma.PrismaClientKnownRequestError &&
        erreur.code === 'P2002'
      ) {
        throw new ForbiddenException(
          'Cette identité est déjà associée à un autre compte.',
        );
      }
      throw erreur;
    }
  }

  private async chiffrerTransaction(
    transaction: TransactionConnexion,
  ): Promise<string> {
    return new EncryptJWT({ ...transaction })
      .setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
      .setIssuedAt()
      .setExpirationTime('10m')
      .encrypt(this.cleJwe);
  }

  private async dechiffrerTransaction(
    jeton: string,
  ): Promise<TransactionConnexion> {
    try {
      const { payload } = await jwtDecrypt(jeton, this.cleJwe);
      if (
        typeof payload.state !== 'string' ||
        typeof payload.nonce !== 'string' ||
        typeof payload.codeVerifier !== 'string'
      ) {
        throw new Error('Transaction incomplète.');
      }
      return {
        state: payload.state,
        nonce: payload.nonce,
        codeVerifier: payload.codeVerifier,
        returnTo:
          typeof payload.returnTo === 'string'
            ? payload.returnTo
            : undefined,
      };
    } catch (erreur: unknown) {
      this.logger.warn(
        `Transaction de connexion invalide: ${erreur instanceof Error ? erreur.message : String(erreur)}`,
      );
      throw new BadRequestException(
        'La transaction de connexion est invalide ou expirée.',
      );
    }
  }

  private normaliserRetour(retour?: string): string | undefined {
    if (retour === undefined || retour.length === 0 || retour.length > 2048) {
      return undefined;
    }
    if (!retour.startsWith('/') || retour.startsWith('//')) {
      return undefined;
    }
    return retour;
  }

  /**
   * Après connexion, le front affiche « Connexion réussie » sur sa page
   * d'accueil puis ouvre la page demandée (`retour`).
   */
  private construireUrlFrontend(retour?: string): string {
    const parametres = new URLSearchParams({
      connexion: 'reussie',
      retour: retour ?? '/',
    });
    return `${env.FRONTEND_BASE_URL}${PAGE_CONNEXION_FRONTEND}?${parametres}`;
  }
}
