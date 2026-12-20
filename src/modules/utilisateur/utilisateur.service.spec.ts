import { BadRequestException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import type { PrismaService } from '../../infrastructure/prisma/prisma.service.js';
import {
  createImageFilePipe,
  createOptionalImageFilePipe,
} from '../../common/pipes/image-file.pipe.js';
import { StatutInvitation } from '../../generated/prisma/enums.js';
import { CreerUtilisateurDto } from './dtos/utilisateur.dto.js';
import { UtilisateurService } from './utilisateur.service.js';

vi.hoisted(() => {
  process.env.NODE_ENV = 'development';
});

describe('UtilisateurService', () => {
  it('normalise et valide les identifiants de création', async () => {
    const dto = plainToInstance(CreerUtilisateurDto, {
      nom: ' Opérateur ',
      email: ' Rakoto.User01@GMAIL.COM ',
      roles: ' operateur, adjoint ',
      groupes: '1, 2',
    });

    expect(await validate(dto)).toEqual([]);
    expect(dto.nom).toBe('Opérateur');
    expect(dto.email).toBe('rakoto.user01@gmail.com');
    expect(dto.roles).toEqual(['OPERATEUR', 'ADJOINT']);
    expect(dto.groupes).toEqual([1, 2]);
  });

  it('refuse une adresse e-mail invalide', async () => {
    const dto = plainToInstance(CreerUtilisateurDto, {
      nom: 'Opérateur',
      email: 'invalid',
    });

    expect(await validate(dto)).not.toEqual([]);
  });

  it('refuse un filtre de rôle inconnu', async () => {
    const service = new UtilisateurService(
      {
        role: { findMany: vi.fn().mockResolvedValue([]) },
      } as unknown as PrismaService,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );

    await expect(
      service.lister({ role: 'ADJOINT,INCONNU' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('filtre les utilisateurs avec les rôles RBAC demandés', async () => {
    const role = { id: 7, code: 'OPERATEUR', actif: true };
    const maintenant = new Date();
    const roleFindMany = vi.fn().mockResolvedValue([role]);
    const utilisateurFindMany = vi.fn().mockResolvedValue([
      {
        id: 1,
        keycloakId: null,
        nom: 'Opérateur',
        email: 'user01@example.com',
        actif: true,
        profil: null,
        createdAt: maintenant,
        updatedAt: maintenant,
        roles: [{ role }],
        groupes: [],
      },
    ]);
    const prisma = {
      role: { findMany: roleFindMany },
      utilisateur: { findMany: utilisateurFindMany },
    } as unknown as PrismaService;
    const service = new UtilisateurService(
      prisma,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );

    await service.lister({ role: ' operateur ' });

    expect(roleFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { code: { in: ['OPERATEUR'] } } }),
    );
    expect(utilisateurFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { roles: { some: { roleId: { in: [7] } } } },
      }),
    );
  });

  it('crée l’identité Keycloak puis envoie l’invitation', async () => {
    const maintenant = new Date();
    const create = vi.fn(
      async ({ data }: { data: Record<string, unknown> }) => ({
        id: 1,
        keycloakId: data.keycloakId,
        nom: data.nom,
        email: data.email,
        actif: true,
        profil: data.profil ?? null,
        createdAt: maintenant,
        updatedAt: maintenant,
        roles: [],
        groupes: [],
      }),
    );
    const prisma = {
      utilisateur: {
        findUnique: vi.fn().mockResolvedValue(null),
        create,
      },
    } as unknown as PrismaService;
    const keycloak = {
      creerUtilisateur: vi.fn().mockResolvedValue({
        utilisateur: { id: 'keycloak-1' },
        cree: true,
      }),
    };
    const invitations = {
      envoyer: vi.fn().mockResolvedValue({
        id: 7,
        email: 'user01@example.com',
        keycloakId: 'keycloak-1',
        statut: StatutInvitation.ENVOYEE,
        expireLe: maintenant,
        envoyeeLe: maintenant,
        accepteeLe: null,
        derniereErreur: null,
        utilisateurId: 1,
        creeeParId: 42,
        createdAt: maintenant,
        updatedAt: maintenant,
      }),
      versReponse: vi.fn((invitation: object) => invitation),
    };

    const service = new UtilisateurService(
      prisma,
      keycloak as never,
      invitations as never,
      { revoquerToutesSessions: vi.fn() } as never,
      {
        executerEtNotifier: (action: (tx: unknown) => unknown) => action(prisma),
      } as never,
    );

    const resultat = await service.creer(
      { nom: 'Opérateur', email: 'USER01@example.com' },
      { creeeParId: 42 },
    );

    expect(keycloak.creerUtilisateur).toHaveBeenCalledWith({
      email: 'user01@example.com',
      nom: 'Opérateur',
    });
    expect(create.mock.calls[0][0].data).toMatchObject({
      keycloakId: 'keycloak-1',
      email: 'user01@example.com',
      nom: 'Opérateur',
      roles: { create: [] },
      groupes: { create: [] },
    });
    expect(invitations.envoyer).toHaveBeenCalledWith({
      utilisateurId: 1,
      email: 'user01@example.com',
      keycloakId: 'keycloak-1',
      creeeParId: 42,
    });
    expect(resultat.message).toContain('invitation');
    expect(resultat.utilisateur.keycloakId).toBe('keycloak-1');
  });

  it('valide le type image du profil et permet son omission', async () => {
    const fichierInvalide = {
      fieldname: 'profil',
      originalname: 'profil.txt',
      encoding: '7bit',
      mimetype: 'text/plain',
      size: 4,
    };

    await expect(
      createOptionalImageFilePipe().transform(fichierInvalide),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      createOptionalImageFilePipe().transform(undefined),
    ).resolves.toBeUndefined();
    await expect(
      createImageFilePipe().transform(undefined),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
