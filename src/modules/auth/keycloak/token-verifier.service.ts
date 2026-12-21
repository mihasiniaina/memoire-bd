import {
  BadGatewayException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import {
  createRemoteJWKSet,
  errors as joseErrors,
  jwtVerify,
  type JWTPayload,
  type JWTVerifyGetKey,
} from 'jose';
import { env } from '../../../common/settings/env.validator.js';

/** Revendications utiles d'un jeton d'accès Keycloak vérifié. */
export interface JetonAccesVerifie {
  sub: string;
  azp: string;
  exp: number;
  iat?: number;
  sid?: string;
  email?: string;
  preferredUsername?: string;
  rolesRealm: string[];
  scope?: string;
}

const TOLERANCE_HORLOGE_SECONDES = 30;

/**
 * Vérifie cryptographiquement les jetons d'accès émis par Keycloak :
 * signature (JWKS distant, mis en cache et rafraîchi à la rotation des clés),
 * émetteur, client autorisé (azp), expiration et date d'entrée en vigueur.
 */
@Injectable()
export class TokenVerifierService {
  private readonly logger = new Logger(TokenVerifierService.name);
  private readonly jwks: JWTVerifyGetKey = this.creerJwks();

  /** Source des clés publiques ; surchargeable pour les tests. */
  protected creerJwks(): JWTVerifyGetKey {
    return createRemoteJWKSet(
      new URL(`${env.KEYCLOAK_ISSUER}/protocol/openid-connect/certs`),
      {
        timeoutDuration: env.KEYCLOAK_TIMEOUT_MS,
        cooldownDuration: 30_000,
        cacheMaxAge: 10 * 60_000,
      },
    );
  }

  /**
   * Vérifie un jeton d'accès Keycloak et en extrait les revendications utiles.
   *
   * @param jeton - Jeton d'accès brut.
   * @param subAttendu - Sujet attendu (celui de la session), vérifié s'il est fourni.
   * @returns Les revendications vérifiées.
   * @throws JetonInvalideException si le jeton est rejeté (401).
   * @throws BadGatewayException si les clés de Keycloak sont inaccessibles (502).
   */
  async verifierJetonAcces(
    jeton: string,
    subAttendu?: string,
  ): Promise<JetonAccesVerifie> {
    let payload: JWTPayload;
    try {
      ({ payload } = await jwtVerify(jeton, this.jwks, {
        issuer: env.KEYCLOAK_ISSUER,
        algorithms: ['RS256', 'PS256', 'ES256'],
        clockTolerance: TOLERANCE_HORLOGE_SECONDES,
        requiredClaims: ['sub', 'exp', 'iat'],
      }));
    } catch (erreur: unknown) {
      throw this.traduireErreur(erreur);
    }

    if (payload.azp !== env.KEYCLOAK_BFF_CLIENT_ID) {
      throw new JetonInvalideException(
        'Jeton d’accès émis pour un autre client.',
      );
    }
    if (subAttendu !== undefined && payload.sub !== subAttendu) {
      throw new JetonInvalideException(
        'Le jeton d’accès ne correspond pas à la session.',
      );
    }
    return TokenVerifierService.extraire(payload);
  }

  /** Extrait les revendications utiles, dont les rôles du realm. */
  private static extraire(payload: JWTPayload): JetonAccesVerifie {
    const realm = payload.realm_access as { roles?: unknown } | undefined;
    const roles = Array.isArray(realm?.roles)
      ? realm.roles.filter((r): r is string => typeof r === 'string')
      : [];
    const texte = (valeur: unknown): string | undefined =>
      typeof valeur === 'string' ? valeur : undefined;
    return {
      sub: payload.sub as string,
      azp: payload.azp as string,
      exp: payload.exp as number,
      iat: payload.iat,
      sid: texte(payload.sid),
      email: texte(payload.email),
      preferredUsername: texte(payload.preferred_username),
      rolesRealm: roles,
      scope: texte(payload.scope),
    };
  }

  /**
   * Un jeton rejeté donne 401 ; une indisponibilité du JWKS donne 502,
   * pour ne pas révoquer une session saine pendant une panne de Keycloak.
   */
  private traduireErreur(erreur: unknown): Error {
    if (erreur instanceof joseErrors.JWTExpired) {
      return new JetonInvalideException('Jeton d’accès expiré.');
    }
    if (
      erreur instanceof joseErrors.JOSEError &&
      !(erreur instanceof joseErrors.JWKSTimeout)
    ) {
      this.logger.warn(`Jeton d’accès rejeté: ${erreur.code}`);
      return new JetonInvalideException('Jeton d’accès invalide.');
    }
    this.logger.error(
      `Vérification du jeton impossible: ${erreur instanceof Error ? erreur.message : String(erreur)}`,
    );
    return new BadGatewayException(
      'Le fournisseur d’identité est momentanément indisponible.',
    );
  }
}

/** Jeton rejeté (signature, émetteur, client, sujet ou expiration). */
export class JetonInvalideException extends UnauthorizedException {}
