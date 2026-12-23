import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PrismaPGlite } from 'pglite-prisma-adapter';
import { PrismaClient, type Prisma } from '../../../generated/prisma/client.js';
import type { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { TransitionAttestationInterditeError } from '../domain/etat-attestation.js';
import { UseAttestationDto } from '../dtos/use-attestation.dto.js';
import { AttestationRepository } from '../repositories/attestation.repository.js';
import { UseAttestationUseCase } from './attestation.use.js';

/** Utilisation simulée sur le schéma réel. */
const DOSSIER = join(process.cwd(), 'prisma', 'migrations');
const jour = (date: string) => new Date(`${date}T00:00:00.000Z`);

let db: PGlite;
let prisma: PrismaClient;
let depot: AttestationRepository;
let cas: UseAttestationUseCase;
let prestataireID: number;
let sequence = 0;

/** Validée le 22/12/2026 à 00 h 30 à Antananarivo (encore le 21 en UTC). */
const VALIDEE = {
  statut: 'VALIDEE',
  dateValidation: new Date('2026-12-21T21:30:00Z'),
  dateExpiration: jour('2027-01-21'),
} as const;

const creer = async (champs: Partial<Prisma.AttestationUncheckedCreateInput> = VALIDEE) => {
  sequence += 1;
  const { id } = await prisma.attestation.create({
    data: {
      naturePrestation: `Consultation ${sequence}`,
      datePEC: jour('2026-12-01'),
      prestataireID,
      idpBeneficiaire: 'IDP-1',
      ...champs,
    },
  });
  return id;
};
const enBase = (id: number) => prisma.attestation.findUniqueOrThrow({ where: { id } });

beforeAll(async () => {
  db = new PGlite({ extensions: { btree_gist } });
  for (const migration of readdirSync(DOSSIER).filter((nom) => !nom.endsWith('.toml')).sort()) {
    await db.exec(readFileSync(join(DOSSIER, migration, 'migration.sql'), 'utf8'));
  }
  prisma = new PrismaClient({ adapter: new PrismaPGlite(db) });

  const personne = await prisma.personne.create({
    data: { nom: 'RABE', prenom: 'Hery', dateNaissance: jour('1990-01-01'), sexe: 'MASCULIN' },
  });
  await prisma.agent.create({
    data: {
      id: personne.id,
      matricule: 1,
      carteProfessionnellePath: 'carte.png',
      dateEntree: jour('2020-01-01'),
      statutPEC: 'AGENT',
      agentType: 'AGENT_RETRAITE',
    },
  });
  await prisma.beneficiaire.create({ data: { id: personne.id, idp: 'IDP-1' } });
  const lieu = await prisma.lieu.create({ data: { nom: 'Toamasina' } });
  const categorie = await prisma.categoriePrestataire.create({ data: { nom: 'Clinique' } });
  const prestataire = await prisma.prestataire.create({
    data: {
      nom: 'Clinique A',
      adresse: 'Toamasina',
      statut: 'PRIVE',
      nif: 'NIF',
      stat: 'STAT',
      dateDebutConvention: jour('2026-01-01'),
      dateFinConvention: jour('2027-01-01'),
      listePrestation: 'Consultations',
      conventionPath: 'convention.pdf',
      lieuID: lieu.id,
      categorieID: categorie.id,
    },
  });
  prestataireID = prestataire.id;

  const service = prisma as unknown as PrismaService;
  depot = new AttestationRepository(service);
  cas = new UseAttestationUseCase(service, depot);
}, 60_000);

afterAll(async () => {
  await prisma?.$disconnect();
  await db?.close();
});

describe('UseAttestationUseCase', () => {
  it('enregistre le jour d’utilisation sans changer le statut ni l’expiration', async () => {
    const id = await creer();
    expect(await cas.execute(id, new Date('2027-01-10T15:00:00Z'))).toMatchObject({
      statut: 'VALIDEE',
      dateUtilisation: jour('2027-01-10'),
      dateExpiration: jour('2027-01-21'),
    });
  });

  it('accepte une utilisation après l’expiration', async () => {
    const utilisee = await cas.execute(await creer(), jour('2027-02-02'));
    expect(utilisee.dateUtilisation!.getTime()).toBeGreaterThan(utilisee.dateExpiration!.getTime());
  });

  it('accepte le jour de la validation à Antananarivo, refuse la veille', async () => {
    const id = await creer();
    const erreur = await cas.execute(id, jour('2026-12-21')).catch((e: unknown) => e);
    expect(erreur).toBeInstanceOf(BadRequestException);
    expect((erreur as Error).message).toContain('22/12/2026');
    expect((await enBase(id)).dateUtilisation).toBeNull();
    expect((await cas.execute(id, jour('2026-12-22'))).dateUtilisation).toEqual(jour('2026-12-22'));
  });

  it.each(['EN_ATTENTE', 'REFUSEE'] as const)('refuse une attestation %s', async (statut) => {
    const id = await creer({ statut });
    await expect(cas.execute(id, jour('2027-01-10'))).rejects.toBeInstanceOf(
      TransitionAttestationInterditeError,
    );
  });

  it('refuse une seconde utilisation et garde la première date', async () => {
    const id = await creer();
    await cas.execute(id, jour('2027-01-10'));
    const erreur = await cas.execute(id, jour('2027-01-12')).catch((e: unknown) => e);
    expect(erreur).toBeInstanceOf(ConflictException);
    expect((erreur as Error).message).toContain('10/01/2027');
    expect((await enBase(id)).dateUtilisation).toEqual(jour('2027-01-10'));
  });

  it('deux utilisations simultanées : une seule réussit', async () => {
    const id = await creer();
    const resultats = await Promise.allSettled([
      cas.execute(id, jour('2027-01-10')),
      cas.execute(id, jour('2027-01-11')),
    ]);
    expect(resultats.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
  });

  it('l’écriture refuse seule une attestation utilisée depuis la lecture', async () => {
    const id = await creer();
    const perimee = await depot.findById(id);
    await cas.execute(id, jour('2027-01-10'));
    // La première lecture date d'avant l'utilisation : seul l'UPDATE peut bloquer.
    vi.spyOn(depot, 'findById').mockResolvedValueOnce(perimee);
    await expect(cas.execute(id, jour('2027-01-12'))).rejects.toBeInstanceOf(ConflictException);
    expect((await enBase(id)).dateUtilisation).toEqual(jour('2027-01-10'));
  });
});

describe('UseAttestationDto', () => {
  const erreurs = async (corps: object) =>
    (await validate(plainToInstance(UseAttestationDto, corps))).map((e) => e.property);

  it.each([[{}], [{ dateUtilisation: null }], [{ dateUtilisation: '2027-02-31' }], [{ dateUtilisation: 'demain' }], [{ dateUtilisation: 5 }]])(
    'refuse %j',
    async (corps) => {
      expect(await erreurs(corps)).toEqual(['dateUtilisation']);
    },
  );

  it('accepte une date future', async () => {
    expect(await erreurs({ dateUtilisation: '2027-01-15' })).toEqual([]);
  });
});

it('la migration crée la permission attestations.simuler', async () => {
  // Base neuve : le rôle ADMIN n'existe pas encore, seed:securite lui donnera tout le catalogue.
  expect(await prisma.permission.count({ where: { code: 'attestations.simuler' } })).toBe(1);
});
