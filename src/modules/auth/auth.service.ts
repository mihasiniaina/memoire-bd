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
import { estEmailAutorise, messageEmailAutorise } from '../../common/utils/gmail.js';
import { KeycloakOidcService } from './keycloak/keycloak-oidc.service.js';
import { statutsPermettant } from '../securite/invitations/domain/etat-invitation.js';
import { construireUrlApresConnexion } from './redirection-frontend.js';
import {
  SessionService,
  type SessionCreee,
} from './session/session.service.js';


/** Données de la transaction OIDC conservées entre la redirection et le callback. */
interface TransactionConnexion {
  state: string;
  nonce: string;
  codeVerifier: string;
  returnTo?: string;
}

/** Session créée et adresse du front vers laquelle rediriger. */
export interface ResultatConnexion {
  session: SessionCreee;
  redirectTo: string;
}

/** Message de déconnexion et URL de déconnexion Keycloak éventuelle. */
export interface ResultatDeconnexion {
  message: string;
  url?: string;
}

/** Orchestre le flux de connexion OIDC, le rafraîchissement et la déconnexion. */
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

    if (utilisateur.premiereConnexionLe === null) {
      await this.prisma.utilisateur.updateMany({
        where: { id: utilisateur.id, premiereConnexionLe: null },
        // L'auteur est la personne elle-même, pas le dernier à avoir modifié sa fiche.
        data: { premiereConnexionLe: new Date(), updatedBy: utilisateur.id },
      });
    }

    // Par le compte et non par l'adresse, qui a pu changer ; même expirée : la
    // personne est entrée, l'annuler supprimerait un compte utilisé.
    await this.prisma.invitation.updateMany({
      where: {
        utilisateurId: utilisateur.id,
        statut: { in: statutsPermettant('accepter') },
      },
      data: {
        statut: 'ACCEPTEE',
        accepteeLe: new Date(),
        derniereErreur: null,
        updatedBy: utilisateur.id,
      },
    });

    return {
      session,
      redirectTo: this.construireUrlFrontend(transaction.returnTo),
    };
  }

  /**
   * Force le rafraîchissement des jetons de la session.
   *
   * @param cookie - Valeur brute du cookie de session.
   * @returns Le contexte d'authentification à jour.
   * @throws UnauthorizedException si la session est expirée ou invalide.
   */
  async rafraichir(cookie: string): Promise<AuthContext> {
    const contexte = await this.sessions.rafraichirMaintenant(cookie);
    if (contexte === null) {
      throw new UnauthorizedException('Session expirée ou invalide.');
    }
    return contexte;
  }

  /**
   * Révoque le refresh token chez Keycloak puis la session locale.
   * L'absence d'URL de déconnexion Keycloak n'empêche pas la déconnexion locale.
   *
   * @param cookie - Valeur brute du cookie de session.
   * @returns Un message et, si disponible, l'URL de déconnexion Keycloak.
   */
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

  /** Adresse du front après une inscription par invitation (`?inscription=terminee`). */
  finaliserInscription(): string {
    return `${env.FRONTEND_BASE_URL}/?inscription=terminee`;
  }

  /**
   * Retrouve l'utilisateur par son identifiant Keycloak, sinon par son e-mail ; à la
   * première connexion, lie l'identité Keycloak au compte provisionné.
   *
   * @param identite - Identité extraite du jeton d'identité.
   * @returns L'utilisateur local actif.
   * @throws ForbiddenException si le compte est désactivé, non provisionné, déjà lié à une
   * autre identité, si l'e-mail n'est pas d'un domaine autorisé ou n'est pas vérifié.
   */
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

    if (!estEmailAutorise(identite.email)) {
      throw new ForbiddenException(messageEmailAutorise());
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

  /** Chiffre la transaction en JWE (A256GCM) valable 10 minutes. */
  private async chiffrerTransaction(
    transaction: TransactionConnexion,
  ): Promise<string> {
    return new EncryptJWT({ ...transaction })
      .setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
      .setIssuedAt()
      .setExpirationTime('10m')
      .encrypt(this.cleJwe);
  }

  /**
   * Déchiffre et valide la transaction lue dans le cookie.
   *
   * @throws BadRequestException si la transaction est invalide ou expirée.
   */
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

  /** N'accepte comme adresse de retour qu'un chemin interne (« / » mais pas « // »), sinon `undefined`. */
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
   * Après connexion, la page demandée avec le marqueur « connexion=reussie » :
   * le front affiche le message de succès, la session étant déjà créée.
   */
  private construireUrlFrontend(retour?: string): string {
    return construireUrlApresConnexion(env.FRONTEND_BASE_URL, retour);
  }
}
