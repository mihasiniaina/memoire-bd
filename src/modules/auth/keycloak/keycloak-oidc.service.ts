import {
  BadGatewayException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import * as client from 'openid-client';
import type {
  Configuration,
  IDToken,
  TokenEndpointResponse,
} from 'openid-client';
import { env } from '../../../common/settings/env.validator.js';

export interface ParametresAutorisation {
  state: string;
  nonce: string;
  codeChallenge: string;
}

export interface VerificationsCallback {
  state: string;
  nonce: string;
  codeVerifier: string;
}

@Injectable()
export class KeycloakOidcService {
  private readonly logger = new Logger(KeycloakOidcService.name);
  private configuration?: Promise<Configuration>;

  /** Découvre la configuration OIDC une seule fois, avec réessai en cas d'échec. */
  private obtenirConfiguration(): Promise<Configuration> {
    if (this.configuration === undefined) {
      const options: client.DiscoveryRequestOptions = {
        timeout: Math.ceil(env.KEYCLOAK_TIMEOUT_MS / 1000),
      };
      if (!env.KEYCLOAK_ISSUER.startsWith('https://')) {
        options.execute = [client.allowInsecureRequests];
      }
      this.configuration = client
        .discovery(
          new URL(env.KEYCLOAK_ISSUER),
          env.KEYCLOAK_BFF_CLIENT_ID,
          env.KEYCLOAK_BFF_CLIENT_SECRET,
          undefined,
          options,
        )
        .catch((erreur: unknown) => {
          this.configuration = undefined;
          this.logger.error(
            `Découverte OIDC impossible: ${erreur instanceof Error ? erreur.message : String(erreur)}`,
          );
          throw new BadGatewayException(
            'Le fournisseur d’identité est momentanément indisponible.',
          );
        });
    }
    return this.configuration;
  }

  async creerUrlAutorisation(
    parametres: ParametresAutorisation,
  ): Promise<URL> {
    const configuration = await this.obtenirConfiguration();
    return client.buildAuthorizationUrl(configuration, {
      redirect_uri: env.KEYCLOAK_CALLBACK_URL,
      scope: 'openid profile email',
      response_type: 'code',
      code_challenge: parametres.codeChallenge,
      code_challenge_method: 'S256',
      state: parametres.state,
      nonce: parametres.nonce,
    });
  }

  async echangerCode(
    urlCallback: URL,
    verifications: VerificationsCallback,
  ): Promise<
    TokenEndpointResponse & client.TokenEndpointResponseHelpers
  > {
    try {
      return await client.authorizationCodeGrant(
        await this.obtenirConfiguration(),
        urlCallback,
        {
          expectedState: verifications.state,
          expectedNonce: verifications.nonce,
          pkceCodeVerifier: verifications.codeVerifier,
          idTokenExpected: true,
        },
      );
    } catch (erreur: unknown) {
      throw this.traduireErreur(erreur, 'échange du code');
    }
  }

  async rafraichir(
    refreshToken: string,
  ): Promise<
    TokenEndpointResponse & client.TokenEndpointResponseHelpers
  > {
    try {
      return await client.refreshTokenGrant(
        await this.obtenirConfiguration(),
        refreshToken,
      );
    } catch (erreur: unknown) {
      throw this.traduireErreur(erreur, 'rafraîchissement du jeton');
    }
  }

  async revoquer(refreshToken: string): Promise<void> {
    try {
      await client.tokenRevocation(
        await this.obtenirConfiguration(),
        refreshToken,
        { token_type_hint: 'refresh_token' },
      );
    } catch (erreur: unknown) {
      this.logger.warn(
        `Révocation du jeton impossible: ${erreur instanceof Error ? erreur.message : String(erreur)}`,
      );
    }
  }

  async construireUrlDeconnexion(idToken?: string): Promise<string> {
    const configuration = await this.obtenirConfiguration();
    const parametres: Record<string, string> = {
      client_id: env.KEYCLOAK_BFF_CLIENT_ID,
      post_logout_redirect_uri: env.FRONTEND_BASE_URL,
    };
    if (idToken !== undefined) {
      parametres.id_token_hint = idToken;
    }
    return client.buildEndSessionUrl(configuration, parametres).toString();
  }

  extraireIdentite(claims: IDToken | undefined): {
    sub: string;
    email?: string;
    nom?: string;
    emailVerifie?: boolean;
  } {
    if (claims === undefined || typeof claims.sub !== 'string') {
      throw new UnauthorizedException(
        'Le jeton d’identité ne contient pas d’identifiant.',
      );
    }
    return {
      sub: claims.sub,
      email:
        typeof claims.email === 'string'
          ? claims.email.trim().toLowerCase()
          : undefined,
      nom:
        typeof claims.name === 'string'
          ? claims.name
          : typeof claims.preferred_username === 'string'
            ? claims.preferred_username
            : undefined,
      emailVerifie:
        typeof claims.email_verified === 'boolean'
          ? claims.email_verified
          : undefined,
    };
  }

  private traduireErreur(erreur: unknown, operation: string): Error {
    const details =
      erreur instanceof client.ResponseBodyError
        ? `${erreur.error}${erreur.error_description ? `: ${erreur.error_description}` : ''}`
        : erreur instanceof Error
          ? erreur.message
          : String(erreur);
    this.logger.warn(`Keycloak ${operation} échoué: ${details}`);

    if (
      erreur instanceof client.ResponseBodyError &&
      erreur.error === 'invalid_grant'
    ) {
      return new UnauthorizedException(
        'La session Keycloak a expiré, veuillez vous reconnecter.',
      );
    }
    return new BadGatewayException(
      'Le fournisseur d’identité a refusé ou n’a pas pu traiter la requête.',
    );
  }
}
