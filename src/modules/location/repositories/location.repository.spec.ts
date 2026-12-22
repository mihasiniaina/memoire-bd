import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import { PreconditionFailedException, ConflictException } from '@nestjs/common';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PrismaPGlite } from 'pglite-prisma-adapter';
import { PrismaClient } from '../../../generated/prisma/client.js';
import type { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { LocationRepository } from './location.repository.js';
import { verifierVersion } from '../../../common/concurrence/version.js';

/** Unicité des noms (D14) et contrôle de version (C3) des lieux, sur le schéma réel. */
const DOSSIER = join(process.cwd(), 'prisma', 'migrations');

let db: PGlite;
let prisma: PrismaClient;
let lieux: LocationRepository;

beforeAll(async () => {
  db = new PGlite({ extensions: { btree_gist } });
  for (const migration of readdirSync(DOSSIER).filter((nom) => !nom.endsWith('.toml')).sort()) {
    await db.exec(readFileSync(join(DOSSIER, migration, 'migration.sql'), 'utf8'));
  }
  prisma = new PrismaClient({ adapter: new PrismaPGlite(db) });
  lieux = new LocationRepository(prisma as unknown as PrismaService);
}, 60_000);

afterAll(async () => {
  await prisma?.$disconnect();
  await db?.close();
});

describe('LocationRepository', () => {
  it('refuse un nom déjà pris, sans tenir compte de la casse', async () => {
    await lieux.create({ nom: 'Toamasina' });
    await expect(lieux.create({ nom: 'TOAMASINA' })).rejects.toBeInstanceOf(ConflictException);
  });

  it('expose une version et accepte une modification avec la bonne version', async () => {
    const lieu = await lieux.create({ nom: 'Onglet' });
    const modifie = await lieux.updatePartial(lieu.id, { nom: 'Onglet A' }, undefined, new Date(lieu.version));
    expect(modifie.nom).toBe('Onglet A');
    expect(modifie.version).not.toBe(lieu.version);
  });

  it('refuse la seconde de deux modifications faites sur la même version (412)', async () => {
    const lu = await lieux.create({ nom: 'Concurrent' });
    const version = new Date(lu.version);
    await new Promise((r) => setTimeout(r, 5));

    await lieux.updatePartial(lu.id, { nom: 'Concurrent A' }, undefined, version);
    await expect(
      lieux.updatePartial(lu.id, { nom: 'Concurrent B' }, undefined, version),
    ).rejects.toBeInstanceOf(PreconditionFailedException);
    expect((await lieux.findById(lu.id)).nom).toBe('Concurrent A');
  });

  it('sans version, la modification passe comme avant', async () => {
    const lieu = await lieux.create({ nom: 'Sans version' });
    expect((await lieux.updatePartial(lieu.id, { nom: 'Sans version 2' })).nom).toBe('Sans version 2');
  });

  it('verifierVersion : accepte la version lue, refuse une version périmée', async () => {
    const lieu = await lieux.create({ nom: 'Verrou' });
    await prisma.$transaction(async (tx) => {
      await verifierVersion(tx, '"pec"."lieux"', 'id', lieu.id, new Date(lieu.version));
    });
    await lieux.updatePartial(lieu.id, { nom: 'Verrou 2' });
    await expect(
      prisma.$transaction((tx) =>
        verifierVersion(tx, '"pec"."lieux"', 'id', lieu.id, new Date(lieu.version)),
      ),
    ).rejects.toBeInstanceOf(PreconditionFailedException);
  });

  it('la base refuse aussi un doublon (index unique), même si l’API est contournée', async () => {
    await lieux.create({ nom: 'Mahajanga' });
    await expect(prisma.lieu.create({ data: { nom: 'mahajanga' } })).rejects.toThrow();
    await expect(prisma.lieu.create({ data: { nom: ' Mahajanga ' } })).rejects.toThrow();
    await expect(prisma.lieu.create({ data: { nom: '   ' } })).rejects.toThrow();
  });

  it('un doublon qui passe la vérification applicative devient une erreur « existe déjà »', async () => {
    await lieux.create({ nom: 'Fianarantsoa' });
    // Deux créations simultanées : la seconde ne voit pas encore la première.
    const sansVerification = Object.create(lieux) as LocationRepository;
    (sansVerification as unknown as { assertNomLibre: () => Promise<void> }).assertNomLibre =
      async () => undefined;
    await expect(sansVerification.create({ nom: 'FIANARANTSOA' })).rejects.toMatchObject({
      message: 'Le lieu existe déjà.',
    });
  });
});
