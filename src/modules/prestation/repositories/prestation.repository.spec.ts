import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import { ConflictException, PreconditionFailedException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { ClsServiceManager } from 'nestjs-cls';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PrismaPGlite } from 'pglite-prisma-adapter';
import { EntityPendingDeletionError } from '../../../common/errors/soft-delete.errors.js';
import { PrismaClient } from '../../../generated/prisma/client.js';
import { AuditContextService } from '../../../infrastructure/audit/audit-context.service.js';
import {
  installerExtensions,
  type PrismaService,
} from '../../../infrastructure/prisma/prisma.service.js';
import type { NotificationService } from '../../notification/notification.service.js';
import { DemandeSuppressionService } from '../../suppression/demande-suppression.service.js';
import { EncoreUtiliseError } from '../../suppression/domain/suppression.errors.js';
import { CreatePrestationDto } from '../dtos/prestation.dto.js';
import { UpdatePrestationUseCase } from '../use-cases/prestation.update.js';
import { PrestationRepository } from './prestation.repository.js';

/** Règles du référentiel des prestations, sur le schéma réel et le client de l'application. */
const DOSSIER = join(process.cwd(), 'prisma', 'migrations');

let db: PGlite;
let prisma: PrismaService;
let prestations: PrestationRepository;
let suppressions: DemandeSuppressionService;
let renommer: UpdatePrestationUseCase;

beforeAll(async () => {
  db = new PGlite({ extensions: { btree_gist } });
  for (const migration of readdirSync(DOSSIER).filter((nom) => !nom.endsWith('.toml')).sort()) {
    await db.exec(readFileSync(join(DOSSIER, migration, 'migration.sql'), 'utf8'));
  }
  await db.exec(`SET TIME ZONE 'UTC'`);
  await db.exec(
    `INSERT INTO utilisateur.utilisateur (id, nom) VALUES (7, 'Demandeur'), (8, 'Approbateur')`,
  );
  prisma = installerExtensions(
    new PrismaClient({ adapter: new PrismaPGlite(db) }),
    new AuditContextService(ClsServiceManager.getClsService()),
  ) as unknown as PrismaService;
  prestations = new PrestationRepository(prisma);
  suppressions = new DemandeSuppressionService(prisma);
  // Sans extensions : elles lisent sur une seconde connexion pendant la
  // transaction, or PGlite n'en a qu'une.
  const simple = new PrismaClient({ adapter: new PrismaPGlite(db) });
  const notifications = {
    executerEtNotifier: (action: (tx: unknown) => Promise<unknown>) =>
      simple.$transaction((tx) => action(tx)),
  } as unknown as NotificationService;
  renommer = new UpdatePrestationUseCase(prestations, notifications);
}, 60_000);

afterAll(async () => {
  await prisma?.$disconnect();
  await db?.close();
});

const demander = (id: number) =>
  suppressions.demander({
    modele: 'prestation',
    identifiant: String(id),
    avecFilles: true,
    motif: 'Doublon',
    demandeurId: 7,
  });

/** Crée un prestataire qui couvre la prestation. */
async function couvrir(prestationID: number, nom: string) {
  const lieu = await prisma.lieu.create({ data: { nom: `Lieu ${nom}` } });
  const categorie = await prisma.categoriePrestataire.create({ data: { nom: `Cat ${nom}` } });
  return prisma.prestataire.create({
    data: {
      nom,
      adresse: 'Antananarivo',
      statut: 'PRIVE',
      nif: `NIF ${nom}`,
      stat: `STAT ${nom}`,
      dateDebutConvention: new Date('2026-01-01'),
      dateFinConvention: new Date('2027-01-01'),
      listePrestation: 'x',
      conventionPath: 'c.pdf',
      lieuID: lieu.id,
      categorieID: categorie.id,
      prestations: { create: { prestationID } },
    },
  });
}

describe('nom d’une prestation', () => {
  it('refuse le même nom sans accents ni majuscules, en citant la prestation existante', async () => {
    await prestations.create({ nom: 'Médicaments' });
    const doublon = prestations.create({ nom: 'MEDICAMENTS.' });
    await expect(doublon).rejects.toBeInstanceOf(ConflictException);
    await expect(doublon).rejects.toThrow('La prestation « Médicaments » existe déjà.');
  });

  it('accepte de corriger un accent, refuse le nom d’une autre prestation', async () => {
    const { id } = await prestations.create({ nom: 'Echographie' });
    expect((await prestations.updatePartial(id, { nom: 'Échographie' })).nom).toBe('Échographie');
    await expect(prestations.updatePartial(id, { nom: 'medicaments' })).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('deux créations simultanées : une seule réussit', async () => {
    // Aucune des deux ne voit l'autre : l'index unique départage.
    const aveugle = Object.create(prestations) as PrestationRepository;
    (aveugle as unknown as { assertNomLibre: () => Promise<void> }).assertNomLibre = async () =>
      undefined;
    const resultats = await Promise.allSettled([
      aveugle.create({ nom: 'Kinésithérapie' }),
      aveugle.create({ nom: 'kinesitherapie' }),
    ]);
    expect(resultats.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(resultats.find((r) => r.status === 'rejected')).toMatchObject({
      reason: { message: 'La prestation existe déjà.' },
    });
  });

  it('refuse une modification faite sur une ancienne version (412)', async () => {
    const lue = await prestations.create({ nom: 'Concurrente' });
    await new Promise((r) => setTimeout(r, 5));
    await renommer.updatePartial(lue.id, { nom: 'Concurrente A' }, new Date(lue.version));
    await expect(
      renommer.updatePartial(lue.id, { nom: 'Concurrente B' }, new Date(lue.version)),
    ).rejects.toBeInstanceOf(PreconditionFailedException);
    expect((await prestations.findById(lue.id)).nom).toBe('Concurrente A');
  });

  it.each([
    ['', false],
    ['   ', false],
    ['???', false],
    [undefined, false],
    ['x'.repeat(101), false],
    ['  Soins   dentaires ', true],
  ])('saisie « %s » : valide = %s', (nom, valide) => {
    const dto = plainToInstance(CreatePrestationDto, { nom });
    expect(validateSync(dto).length === 0).toBe(valide);
    if (valide) expect(dto.nom).toBe('Soins dentaires');
  });
});

describe('suppression d’une prestation', () => {
  it('bloquée tant qu’un prestataire la couvre, possible ensuite', async () => {
    const { id } = await prestations.create({ nom: 'Couverte' });
    await couvrir(id, 'Clinique A');
    expect((await prestations.findById(id)).nombrePrestataires).toBe(1);
    await expect(demander(id)).rejects.toBeInstanceOf(EncoreUtiliseError);

    await prisma.prestatairePrestation.deleteMany({ where: { prestationID: id } });
    await expect(demander(id)).resolves.toMatchObject({ statut: 'EN_ATTENTE' });
    await expect(prestations.updatePartial(id, { nom: 'Autre' })).rejects.toBeInstanceOf(
      EntityPendingDeletionError,
    );
  });

  it('une ancienne attestation ne bloque pas et garde son lien ; le nom redevient libre', async () => {
    const { id } = await prestations.create({ nom: 'Ancienne' });
    const prestataire = await couvrir(id, 'Clinique B');
    await prisma.personne.create({
      data: { id: 900, nom: 'A', prenom: 'B', dateNaissance: new Date('1990-01-01'), sexe: 'MASCULIN' },
    });
    await prisma.beneficiaire.create({ data: { id: 900, idp: 'IDP-900' } });
    const attestation = await prisma.attestation.create({
      data: {
        naturePrestation: 'Ancienne',
        datePEC: new Date('2026-06-01'),
        prestataireID: prestataire.id,
        idpBeneficiaire: 'IDP-900',
        prestationID: id,
      },
    });
    await prisma.prestatairePrestation.deleteMany({ where: { prestationID: id } });

    const demande = await demander(id);
    await suppressions.approuver(demande.id, 8);

    expect((await prestations.findAll()).map((p) => p.id)).not.toContain(id);
    expect(
      await prisma.attestation.findFirstOrThrow({ where: { id: attestation.id } }),
    ).toMatchObject({ prestationID: id, naturePrestation: 'Ancienne' });
    expect((await prestations.create({ nom: 'Ancienne' })).id).not.toBe(id);
  });
});
