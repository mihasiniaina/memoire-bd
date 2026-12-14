import { BadGatewayException } from '@nestjs/common';
import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  SignJWT,
  errors,
  type JSONWebKeySet,
  type JWTVerifyGetKey,
} from 'jose';
import { env } from '../../../common/settings/env.validator.js';
import {
  JetonInvalideException,
  TokenVerifierService,
} from './token-verifier.service.js';

let jwks: JSONWebKeySet;
let indisponible = false;


vi.hoisted(() => {
  process.env.NODE_ENV = 'development';
});

describe('TokenVerifierService', () => {
  let cle: CryptoKey;
  let autreCle: CryptoKey;
  class VerificateurDeTest extends TokenVerifierService {
    protected override creerJwks(): JWTVerifyGetKey {
      return (entete, jeton) => {
        if (indisponible) throw new errors.JWKSTimeout();
        return createLocalJWKSet(jwks)(entete, jeton);
      };
    }
  }
  const service = () => new VerificateurDeTest();

  beforeAll(async () => {
    const paire = await generateKeyPair('RS256');
    const autre = await generateKeyPair('RS256');
    cle = paire.privateKey;
    autreCle = autre.privateKey;
    jwks = { keys: [{ ...(await exportJWK(paire.publicKey)), kid: 'k1', alg: 'RS256' }] };
  });

  const signer = (
    revendications: Record<string, unknown> = {},
    options: { cle?: CryptoKey; exp?: string | number; iss?: string } = {},
  ) =>
    new SignJWT({
      azp: env.KEYCLOAK_BFF_CLIENT_ID,
      email: 'agent@cem.mg',
      realm_access: { roles: ['agent'] },
      ...revendications,
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
      .setSubject('sub-1')
      .setIssuer(options.iss ?? env.KEYCLOAK_ISSUER)
      .setIssuedAt()
      .setExpirationTime(options.exp ?? '5m')
      .sign(options.cle ?? cle);

  it('accepte un jeton valide et extrait ses revendications', async () => {
    const jeton = await service().verifierJetonAcces(await signer(), 'sub-1');
    expect(jeton).toMatchObject({
      sub: 'sub-1',
      azp: env.KEYCLOAK_BFF_CLIENT_ID,
      email: 'agent@cem.mg',
      rolesRealm: ['agent'],
    });
  });

  it.each([
    ['expiré', () => signer({}, { exp: Math.floor(Date.now() / 1000) - 120 })],
    ['mal signé', () => signer({}, { cle: autreCle })],
    ['d’un autre émetteur', () => signer({}, { iss: 'https://pirate/realms/x' })],
    ['d’un autre client', () => signer({ azp: 'autre-client' })],
  ])('rejette un jeton %s', async (_cas, fabriquer) => {
    await expect(
      service().verifierJetonAcces(await fabriquer()),
    ).rejects.toBeInstanceOf(JetonInvalideException);
  });

  it('rejette un jeton dont le sujet ne correspond pas à la session', async () => {
    await expect(
      service().verifierJetonAcces(await signer(), 'sub-2'),
    ).rejects.toBeInstanceOf(JetonInvalideException);
  });

  it('signale une panne JWKS en 502 sans invalider le jeton', async () => {
    const jeton = await signer();
    indisponible = true;
    try {
      await expect(
        service().verifierJetonAcces(jeton),
      ).rejects.toBeInstanceOf(BadGatewayException);
    } finally {
      indisponible = false;
    }
  });
});
