import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import { ConflictException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { ClsServiceManager } from 'nestjs-cls';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PrismaPGlite } from 'pglite-prisma-adapter';
import { PrismaClient } from '../../../generated/prisma/client.js';
import { AuditContextService } from '../../../infrastructure/audit/audit-context.service.js';
import { createAuditExtension } from '../../../infrastructure/audit/audit.extension.js';
import { installerExtensions, type PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { AgentRepository } from '../../agent/repositories/agent.repository.js';
import { BeneficiaryRepository } from '../../beneficiary/repositories/beneficiary.repository.js';
import { LocationRepository } from '../../location/repositories/location.repository.js';
import { NotificationService } from '../../notification/notification.service.js';
import { StructureOrganisationnelleRepository } from '../../organizational-structure/repositories/structure-orga.repository.js';
import { ProviderRepository } from '../../provider/repositories/provider.repository.js';
import { CreateAttestationDto } from '../dtos/create-attestation.dto.js';
import { AttestationRepository } from '../repositories/attestation.repository.js';
import type { AttestationPdfService } from '../services/attesatation-pdf.service.js';
import { SaveAttestationUseCase } from './attestation.save.js';
import { UpdateAttestationUseCase } from './attestation.update.js';

/** Prestation d'une attestation, sur le schéma réel et avec un auteur connecté. */
const DOSSIER = join(process.cwd(), 'prisma', 'migrations');

let db: PGlite;
let prisma: PrismaClient;
let cas: { creer: SaveAttestationUseCase; modifier: UpdateAttestationUseCase };
let jour = 0;
/** Actes imprimés sur les PDF générés. */
let actes: string[] = [];

// Prestataire 1 : Consultation (1) et Radiologie (2). Prestataire 2 : Radiologie (2) et Chirurgie (3).
const CONSULTATION = 1;
const RADIOLOGIE = 2;
const CHIRURGIE = 3;

/** Une date différente à chaque demande, pour ne pas créer de doublon. */
const demande = (prestationID: number, prestataireID = 1) => ({
  prestationID,
  prestataireID,
  idpBeneficiaire: 'IDP-1',
  datePEC: new Date(Date.UTC(2026, 0, ++jour)),
});
const creer = (d: ReturnType<typeof demande>) => cas.creer.execute(d);
const modifier = (id: number, d: Parameters<UpdateAttestationUseCase['execute']>[1]) =>
  cas.modifier.execute(id, d);
const lire = (id: number) =>
  prisma.attestation.findUniqueOrThrow({
    where: { id },
    select: { prestationID: true, naturePrestation: true, prestataireID: true, servicePrestataire: true },
  });
/** Attestation saisie avant la liste des prestations. */
const ancienne = async (naturePrestation: string) =>
  (
    await prisma.attestation.create({
      data: { naturePrestation, prestataireID: 1, idpBeneficiaire: 'IDP-1', datePEC: new Date(Date.UTC(2026, 0, ++jour)) },
    })
  ).id;

beforeAll(async () => {
  db = new PGlite({ extensions: { btree_gist } });
  for (const m of readdirSync(DOSSIER).filter((nom) => !nom.endsWith('.toml')).sort()) {
    await db.exec(readFileSync(join(DOSSIER, m, 'migration.sql'), 'utf8'));
  }
  await db.exec(`
    SET TIME ZONE 'UTC';
    INSERT INTO utilisateur.utilisateur (id, nom) VALUES (7, 'Auteur');
    INSERT INTO pec.lieux (id, nom) VALUES (1, 'Antsirabe');
    INSERT INTO pec.categories_prestataire (id, nom) VALUES (1, 'Clinique');
    INSERT INTO pec.prestataires (id, nom, adresse, status_prestataire, nif, stat,
      dt_debut_convention, dt_fin_convention, convention_path, lieu_id, categorie_id)
    VALUES (1, 'Clinique du Lac', 'a', 'privee', 'N1', 'S1', '2026-01-01', '2027-01-01', 'c', 1, 1),
           (2, 'Hôpital', 'a', 'privee', 'N2', 'S2', '2026-01-01', '2027-01-01', 'c', 1, 1);
    INSERT INTO pec.prestations (id, nom, cle)
    VALUES (1, 'Consultation', 'consultation'), (2, 'Radiologie', 'radiologie'), (3, 'Chirurgie', 'chirurgie');
    INSERT INTO pec.prestataire_prestations (prestataire_id, prestation_id) VALUES (1, 1), (1, 2), (2, 2), (2, 3);
  `);
  // Avec un auteur, comme dans l’application : l’extension d’audit réécrit les données.
  prisma = createAuditExtension(new PrismaClient({ adapter: new PrismaPGlite(db) }), () => 7);
  const personne = await prisma.personne.create({
    data: { nom: 'RABE', prenom: 'Hery', dateNaissance: new Date('1960-01-01'), sexe: 'MASCULIN' },
  });
  await prisma.agent.create({
    data: {
      id: personne.id,
      matricule: 1,
      carteProfessionnellePath: 'carte.png',
      dateEntree: new Date('2000-01-01'),
      statutPEC: 'AGENT',
      agentType: 'AGENT_RETRAITE',
    },
  });
  await prisma.beneficiaire.create({ data: { id: personne.id, idp: 'IDP-1' } });

  const service = prisma as unknown as PrismaService;
  const pdf = {
    generateAndSave: async ({ agent }: { agent: { acte: string } }) => `${actes.push(agent.acte)}.pdf`,
    delete: async () => undefined,
  } as unknown as AttestationPdfService;
  const notifications = { enregistrer: async () => undefined, publier: () => undefined } as unknown as NotificationService;
  const depots = {
    attestation: new AttestationRepository(service),
    beneficiaire: new BeneficiaryRepository(service),
    prestataire: new ProviderRepository(service),
    agent: new AgentRepository(service),
    structure: new StructureOrganisationnelleRepository(service),
    lieu: new LocationRepository(service),
  };
  cas = {
    creer: new SaveAttestationUseCase(
      service, depots.beneficiaire, depots.prestataire, depots.agent, depots.structure, depots.lieu,
      pdf, depots.attestation, notifications,
    ),
    modifier: new UpdateAttestationUseCase(
      service, depots.attestation, pdf, depots.beneficiaire, depots.prestataire, depots.agent,
      depots.structure, depots.lieu, notifications,
    ),
  };
}, 60_000);

afterAll(async () => {
  await prisma?.$disconnect();
  await db?.close();
});

beforeEach(() => {
  actes = [];
});

describe('création', () => {
  it('enregistre le lien et le nom de la prestation, repris sur le PDF', async () => {
    const id = await creer(demande(RADIOLOGIE));
    expect(await lire(id)).toMatchObject({ prestationID: RADIOLOGIE, naturePrestation: 'Radiologie' });
    expect(actes).toEqual(['Radiologie']);
  });

  it('refuse une prestation que le prestataire ne couvre pas, sans rien créer', async () => {
    const avant = await prisma.attestation.count();
    await expect(creer(demande(CHIRURGIE))).rejects.toThrow('« Clinique du Lac » ne couvre pas cette prestation');
    await expect(creer(demande(999))).rejects.toThrow(/ne couvre pas/);
    expect(await prisma.attestation.count()).toBe(avant);
    expect(actes).toEqual([]);
  });

  it('refuse un doublon, même si la prestation a été renommée entre-temps', async () => {
    const d = demande(CONSULTATION);
    const id = await creer(d);
    await expect(creer(d)).rejects.toThrow(ConflictException);
    await prisma.prestation.update({ where: { id: CONSULTATION }, data: { nom: 'Visite' } });
    await expect(creer(d)).rejects.toThrow(ConflictException);
    expect((await lire(id)).naturePrestation).toBe('Consultation');
    await prisma.prestation.update({ where: { id: CONSULTATION }, data: { nom: 'Consultation' } });
  });

  it('exige l’identifiant d’une prestation', () => {
    const erreurs = (prestationID?: unknown) =>
      validateSync(plainToInstance(CreateAttestationDto, { ...demande(1), datePEC: new Date().toISOString(), prestationID }))
        .map((e) => e.property);
    expect(erreurs('2')).not.toContain('prestationID');
    expect(erreurs()).toContain('prestationID');
    expect(erreurs('Radiologie')).toContain('prestationID');
  });
});

describe('modification', () => {
  it('change la prestation, son nom et le PDF', async () => {
    const id = await creer(demande(CONSULTATION));
    await modifier(id, { prestationID: RADIOLOGIE });
    expect(await lire(id)).toMatchObject({ prestationID: RADIOLOGIE, naturePrestation: 'Radiologie' });
    expect(actes.at(-1)).toBe('Radiologie');
    await expect(modifier(id, { prestationID: CHIRURGIE })).rejects.toThrow(/ne couvre pas/);
  });

  it('change d’établissement seulement si la prestation y est couverte', async () => {
    const radio = await creer(demande(RADIOLOGIE));
    await modifier(radio, { prestataireID: 2 });
    expect(await lire(radio)).toMatchObject({ prestataireID: 2, prestationID: RADIOLOGIE });

    const consultation = await creer(demande(CONSULTATION));
    await expect(modifier(consultation, { prestataireID: 2 })).rejects.toThrow(/« Hôpital » ne couvre pas/);
    await modifier(consultation, { prestataireID: 2, prestationID: CHIRURGIE });
    expect(await lire(consultation)).toMatchObject({ prestataireID: 2, naturePrestation: 'Chirurgie' });
  });

  it('garde une prestation retirée du prestataire puis renommée', async () => {
    const id = await creer(demande(CONSULTATION));
    await db.exec(`DELETE FROM pec.prestataire_prestations WHERE prestataire_id = 1 AND prestation_id = 1;
                   UPDATE pec.prestations SET nom = 'Visite' WHERE id = 1`);
    await modifier(id, { prestationID: CONSULTATION, prestataireID: 1, servicePrestataire: 'Accueil' });
    expect(await lire(id)).toMatchObject({
      prestationID: CONSULTATION,
      naturePrestation: 'Consultation',
      servicePrestataire: 'Accueil',
    });
    await db.exec(`INSERT INTO pec.prestataire_prestations (prestataire_id, prestation_id) VALUES (1, 1);
                   UPDATE pec.prestations SET nom = 'Consultation' WHERE id = 1`);
  });

  it('garde un ancien texte libre, sauf si l’établissement ou la prestation change', async () => {
    const id = await ancienne('remplacement dentaire');
    await modifier(id, { servicePrestataire: 'Accueil' });
    expect(await lire(id)).toMatchObject({ prestationID: null, naturePrestation: 'remplacement dentaire' });
    await expect(modifier(id, { prestataireID: 2 })).rejects.toThrow('Choisissez une prestation');
    await modifier(id, { prestationID: RADIOLOGIE });
    expect(await lire(id)).toMatchObject({ prestationID: RADIOLOGIE, naturePrestation: 'Radiologie' });
  });

  it('refuse une prestation en attente de suppression', async () => {
    const id = await creer(demande(CONSULTATION));
    await db.exec(`UPDATE pec.prestations SET "suppressionStatut" = 'en_attente' WHERE id = 2`);
    await expect(creer(demande(RADIOLOGIE))).rejects.toThrow(/ne couvre pas/);
    await expect(modifier(id, { prestationID: RADIOLOGIE })).rejects.toThrow(/ne couvre pas/);
    // Seconde barrière : l'écriture directe d'un lien vers une prestation indisponible.
    const complet = installerExtensions(
      new PrismaClient({ adapter: new PrismaPGlite(db) }),
      new AuditContextService(ClsServiceManager.getClsService()),
    );
    await expect(
      complet.attestation.update({ where: { id }, data: { prestationID: RADIOLOGIE } }).then((a) => a),
    ).rejects.toThrow(/rattacher/);
    await db.exec(`UPDATE pec.prestations SET "suppressionStatut" = NULL WHERE id = 2`);
  });
});
