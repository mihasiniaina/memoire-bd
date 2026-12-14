import { BadGatewayException, UnauthorizedException } from '@nestjs/common';
import type { SessionModel } from '../../../generated/prisma/models.js';
import { SessionService } from './session.service.js';

vi.hoisted(() => {
  process.env.NODE_ENV = 'development';
});

const session = (surcharges: Partial<SessionModel> = {}): SessionModel =>
  ({
    id: 's1',
    keycloakSub: 'sub-1',
    utilisateurId: 7,
    accessTokenChiffre: 'enc:access-ancien',
    refreshTokenChiffre: 'enc:refresh-ancien',
    idTokenChiffre: null,
    csrfTokenChiffre: 'enc:csrf',
    accessExpireLe: new Date(Date.now() - 1000),
    refreshExpireLe: new Date(Date.now() + 3_600_000),
    inactiviteExpireLe: new Date(Date.now() + 3_600_000),
    expirationAbsolue: new Date(Date.now() + 86_400_000),
    derniereActiviteLe: new Date(),
    revoqueeLe: null,
    ...surcharges,
  }) as SessionModel;

function construire() {
  const prisma = {
    session: {
      findUnique: vi.fn().mockResolvedValue(session()),
      update: vi.fn(async ({ data }: { data: Partial<SessionModel> }) =>
        session({ ...data, accessExpireLe: new Date(Date.now() + 300_000) }),
      ),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
  };
  const chiffrement = {
    hacher: (v: string) => v,
    chiffrer: (v: string) => `enc:${v}`,
    dechiffrer: (v: string) => v.replace(/^enc:/, ''),
  };
  const keycloak = {
    rafraichir: vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 10));
      return { access_token: 'access-neuf', refresh_token: 'refresh-neuf', expires_in: 300 };
    }),
  };
  const authorization = {
    chargerUtilisateurAuthentifie: vi.fn().mockResolvedValue({ id: 7, actif: true }),
  };
  const verificateur = {
    verifierJetonAcces: vi.fn().mockResolvedValue({ sub: 'sub-1' }),
  };
  const service = new SessionService(
    prisma as never,
    chiffrement as never,
    keycloak as never,
    authorization as never,
    verificateur as never,
  );
  return { service, prisma, keycloak, verificateur };
}

describe('SessionService — rafraîchissement', () => {
  it('ne consomme le refresh token qu’une fois pour des requêtes concurrentes', async () => {
    const { service, keycloak } = construire();
    const resultats = await Promise.all([
      service.obtenirContexte('s1'),
      service.obtenirContexte('s1'),
      service.obtenirContexte('s1'),
    ]);
    expect(keycloak.rafraichir).toHaveBeenCalledTimes(1);
    expect(resultats.every((r) => r?.utilisateur.id === 7)).toBe(true);
  });

  it('révoque la session quand Keycloak refuse le refresh (invalid_grant)', async () => {
    const { service, keycloak, prisma } = construire();
    keycloak.rafraichir.mockRejectedValueOnce(new UnauthorizedException());
    await expect(service.obtenirContexte('s1')).resolves.toBeNull();
    expect(prisma.session.updateMany).toHaveBeenCalled();
  });

  it('ne révoque pas la session si Keycloak est indisponible', async () => {
    const { service, keycloak, prisma } = construire();
    keycloak.rafraichir.mockRejectedValueOnce(new BadGatewayException());
    await expect(service.obtenirContexte('s1')).rejects.toBeInstanceOf(BadGatewayException);
    expect(prisma.session.updateMany).not.toHaveBeenCalled();
  });

  it('vérifie le nouveau jeton d’accès avant de l’enregistrer', async () => {
    const { service, verificateur, prisma } = construire();
    verificateur.verifierJetonAcces.mockRejectedValueOnce(new UnauthorizedException());
    await expect(service.obtenirContexte('s1')).resolves.toBeNull();
    expect(prisma.session.update).not.toHaveBeenCalled();
  });
});
