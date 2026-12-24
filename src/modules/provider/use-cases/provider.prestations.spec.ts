import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import { ForbiddenException, PreconditionFailedException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PrismaPGlite } from 'pglite-prisma-adapter';
import { PrismaClient } from '../../../generated/prisma/client.js';
import { createAuditExtension } from '../../../infrastructure/audit/audit.extension.js';
import type { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import type { AuthContext } from '../../auth/auth.types.js';
import type { NotificationService } from '../../notification/notification.service.js';
import { PrestationRepository } from '../../prestation/repositories/prestation.repository.js';
import { CreateProviderDto, UpdateProviderDto } from '../dtos/provider.dto.js';
import { ProviderController } from '../provider.controller.js';
import { ProviderRepository } from '../repositories/provider.repository.js';
import { SaveProviderUseCase } from './provider.save.js';
import { UpdateProviderUseCase } from './provider.update.js';

/** Prestations d'un prestataire, sur le schéma réel. */
const DOSSIER = join(process.cwd(), 'prisma', 'migrations');
const RETRAIT = '20261224110000_retrait_liste_prestation';
const sql = (migration: string) => readFileSync(join(DOSSIER, migration, 'migration.sql'), 'utf8');

let db: PGlite;
let prisma: PrismaClient;
let creer: SaveProviderUseCase;
let modifier: UpdateProviderUseCase;
let numero = 0;
let evenements: { type: string; libelle?: string; payload?: unknown }[] = [];

beforeAll(async () => {
  db = new PGlite({ extensions: { btree_gist } });
  const migrations = readdirSync(DOSSIER).filter((nom) => !nom.endsWith('.toml')).sort();
  for (const m of migrations.filter((nom) => nom < RETRAIT)) await db.exec(sql(m));
  await db.exec(`SET TIME ZONE 'UTC'`);

  // Fiches antérieures au retrait : 1 reprise puis prestation renommée, 2 créée depuis,
  // 3 modifiée depuis la première reprise.
  await db.exec(`
    INSERT INTO pec.lieux (id, nom) VALUES (100, 'Lieu');
    INSERT INTO pec.categories_prestataire (id, nom) VALUES (100, 'Catégorie');
    INSERT INTO pec.prestataires (id, nom, adresse, status_prestataire, nif, stat,
      dt_debut_convention, dt_fin_convention, liste_prestation, convention_path, lieu_id, categorie_id, updated_at)
    VALUES (101, 'Un', 'a', 'privee', 'N1', 'S1', '2026-01-01', '2027-01-01', 'Ancien nom', 'c', 100, 100, now() - interval '1 day'),
           (102, 'Deux', 'a', 'privee', 'N2', 'S2', '2026-01-01', '2027-01-01', 'SCANNER; Échographie, scanner', 'c', 100, 100, now()),
           (103, 'Trois', 'a', 'privee', 'N3', 'S3', '2026-01-01', '2027-01-01', 'Échographie', 'c', 100, 100, now() + interval '1 hour');
    INSERT INTO pec.prestations (id, nom, cle) VALUES (101, 'Nouveau nom', 'nouveau nom'), (102, 'Scanner', 'scanner');
    SELECT setval('pec.prestations_id_seq', 200);
    SELECT setval('pec.prestataires_id_seq', 200);
    INSERT INTO pec.prestataire_prestations (prestataire_id, prestation_id) VALUES (101, 101), (103, 102);
  `);
  for (const m of migrations.filter((nom) => nom >= RETRAIT)) await db.exec(sql(m));

  await db.exec(`INSERT INTO utilisateur.utilisateur (id, nom) VALUES (7, 'Auteur')`);
  // Avec un auteur, comme dans l’application : l’extension d’audit réécrit les données.
  prisma = createAuditExtension(new PrismaClient({ adapter: new PrismaPGlite(db) }), () => 7);
  const notifications = {
    executerEtNotifier: async <T>(
      action: (tx: unknown) => Promise<T>,
      evenement: (r: T) => (typeof evenements)[number],
    ) => {
      const r = await prisma.$transaction((tx) => action(tx));
      evenements.push(evenement(r));
      return r;
    },
    enregistrer: async (e: (typeof evenements)[number]) => void evenements.push(e),
  } as unknown as NotificationService;
  const prestataires = new ProviderRepository(prisma as unknown as PrismaService);
  const prestations = new PrestationRepository(prisma as unknown as PrismaService);
  creer = new SaveProviderUseCase(prestataires, prestations, notifications);
  modifier = new UpdateProviderUseCase(prestataires, prestations, notifications);
}, 60_000);

afterAll(async () => {
  await prisma?.$disconnect();
  await db?.close();
});

beforeEach(() => {
  evenements = [];
});

const fiche = (nif = `NIF-${++numero}`) => ({
  nom: `Clinique ${numero}`,
  adresse: 'Antananarivo',
  statut: 'PRIVE' as const,
  nif,
  stat: `STAT-${numero}-${nif}`,
  dateDebutConvention: new Date('2026-01-01'),
  dateFinConvention: new Date('2027-01-01'),
  lieuID: 100,
  categorieID: 100,
});
const noms = (p: { prestations: { nom: string }[] }) => p.prestations.map(({ nom }) => nom);
const prestation = (nom: string, cle: string, enAttente = false) =>
  prisma.prestation.create({
    data: { nom, cle, suppressionStatut: enAttente ? 'EN_ATTENTE' : null },
  });

describe('retrait de liste_prestation', () => {
  it('reprend les fiches récentes, sans recréer l’ancien nom d’une prestation renommée', async () => {
    const lignes = await prisma.prestataire.findMany({
      where: { id: { in: [101, 102, 103] } },
      orderBy: { id: 'asc' },
      select: { prestations: { select: { prestation: { select: { nom: true } } }, orderBy: { prestation: { cle: 'asc' } } } },
    });
    expect(lignes.map((l) => l.prestations.map((p) => p.prestation.nom))).toEqual([
      ['Nouveau nom'],
      ['Échographie', 'Scanner'],
      ['Échographie'],
    ]);
    expect(await prisma.prestation.count({ where: { cle: 'ancien nom' } })).toBe(0);
  });
});

describe('création', () => {
  it('coche des prestations et en ajoute une, avec une notification chacune', async () => {
    const cree = await creer.execute(
      { ...fiche(), prestationIDs: [102, 102], nouvellesPrestations: ['Kinésithérapie'] },
      'c.pdf',
    );
    expect(noms(cree)).toEqual(['Kinésithérapie', 'Scanner']);
    expect(evenements.map((e) => [e.type, e.libelle])).toEqual([
      ['PRESTATION_CREE', 'Kinésithérapie'],
      ['PRESTATAIRE_CREE', cree.nom],
    ]);
  });

  it('un nom déjà connu désigne la prestation existante', async () => {
    const cree = await creer.execute(
      { ...fiche(), prestationIDs: [102], nouvellesPrestations: ['SCANNER.', 'Ostéopathie', 'osteopathie'] },
      'c.pdf',
    );
    expect(cree.prestations).toHaveLength(2);
    expect(await prisma.prestation.count({ where: { cle: { in: ['scanner', 'osteopathie'] } } })).toBe(2);
    expect(evenements.filter((e) => e.type === 'PRESTATION_CREE')).toHaveLength(1);
  });

  it('NIF déjà pris : la nouvelle prestation n’est pas créée', async () => {
    await creer.execute({ ...fiche('NIF-PRIS'), prestationIDs: [102] }, 'c.pdf');
    await expect(
      creer.execute({ ...fiche('NIF-PRIS'), nouvellesPrestations: ['Orpheline'] }, 'c.pdf'),
    ).rejects.toThrow(/existe déjà/);
    expect(await prisma.prestation.count({ where: { cle: 'orpheline' } })).toBe(0);
  });

  it('refuse une fiche sans prestation, ou avec une prestation absente ou en attente de suppression', async () => {
    const attente = await prestation('Partante', 'partante', true);
    await expect(creer.execute(fiche(), 'c.pdf')).rejects.toThrow('Choisissez au moins une prestation.');
    await expect(creer.execute({ ...fiche(), prestationIDs: [9999] }, 'c.pdf')).rejects.toThrow('n’existe plus');
    for (const choix of [{ prestationIDs: [attente.id] }, { nouvellesPrestations: ['PARTANTE'] }]) {
      await expect(creer.execute({ ...fiche(), ...choix }, 'c.pdf')).rejects.toThrow(
        'La prestation « Partante » est en attente de suppression',
      );
    }
  });
});

describe('modification', () => {
  it('remplace la liste, sans réécrire les liaisons gardées, et fait avancer la version', async () => {
    const radio = await prestation('Radiologie', 'radiologie');
    const avant = await creer.execute({ ...fiche(), prestationIDs: [102, 101] }, 'c.pdf');
    const lien = { prestataireID_prestationID: { prestataireID: avant.id, prestationID: 102 } };
    const { createdAt } = await prisma.prestatairePrestation.findUniqueOrThrow({ where: lien });
    await new Promise((r) => setTimeout(r, 5));

    const apres = await modifier.updatePartial(avant.id, { prestationIDs: [102, radio.id] }, new Date(avant.version));
    expect(noms(apres)).toEqual(['Radiologie', 'Scanner']);
    expect((await prisma.prestatairePrestation.findUniqueOrThrow({ where: lien })).createdAt).toEqual(createdAt);
    expect(evenements.at(-1)).toMatchObject({ type: 'PRESTATAIRE_MODIFIE', payload: { champsModifies: ['prestations'] } });
    await expect(
      modifier.updatePartial(avant.id, { prestationIDs: [102] }, new Date(avant.version)),
    ).rejects.toBeInstanceOf(PreconditionFailedException);
  });

  it('un ajout seul garde la liste ; une liste vide est refusée ; sans choix, rien ne change', async () => {
    const { id } = await creer.execute({ ...fiche(), prestationIDs: [102] }, 'c.pdf');
    expect(noms(await modifier.updatePartial(id, { nouvellesPrestations: ['Vaccination'] }))).toEqual(['Scanner', 'Vaccination']);
    await expect(modifier.updatePartial(id, { prestationIDs: [] })).rejects.toThrow('au moins une prestation');
    expect(noms(await modifier.updatePartial(id, { nom: 'Autre' }))).toEqual(['Scanner', 'Vaccination']);
    expect(noms(await modifier.updatePartial(id, { prestationIDs: [], nouvellesPrestations: ['Vaccination'] }))).toEqual(['Vaccination']);
  });
});

describe('saisie et droits', () => {
  it('une valeur seule du multipart devient une liste', () => {
    const dto = plainToInstance(CreateProviderDto, { prestationIDs: '3', nouvellesPrestations: '  Soins   dentaires ' });
    expect(dto).toMatchObject({ prestationIDs: [3], nouvellesPrestations: ['Soins dentaires'] });
  });

  it.each([
    [{ prestationIDs: ['x'] }],
    [{ prestationIDs: [99_999_999_999] }],
    [{ nouvellesPrestations: ['???'] }],
    [{ nouvellesPrestations: ['x'.repeat(101)] }],
    [{ nouvellesPrestations: [{}] }],
  ])('refuse %j', (corps) => {
    expect(validateSync(plainToInstance(UpdateProviderDto, corps))).toHaveLength(1);
  });

  it('ajouter une prestation demande prestations.creer', async () => {
    const appels: unknown[] = [];
    const controleur = Object.assign(Object.create(ProviderController.prototype) as ProviderController, {
      updateProviderUseCase: { updatePartial: async (...a: unknown[]) => void appels.push(a) },
    });
    const auth = (...permissions: string[]) => ({ utilisateur: { permissions } }) as unknown as AuthContext;
    const ajout = { nouvellesPrestations: ['Yoga'] };
    await expect(controleur.update(1, ajout, auth('prestataires.modifier'))).rejects.toBeInstanceOf(ForbiddenException);
    await controleur.update(1, { prestationIDs: [1] }, auth('prestataires.modifier'));
    await controleur.update(1, ajout, auth('prestations.creer'));
    expect(appels).toHaveLength(2);
  });
});
