import { PreconditionFailedException } from '@nestjs/common';
import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PrismaPGlite } from 'pglite-prisma-adapter';
import { PrismaClient } from '../../../generated/prisma/client.js';
import type { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { TransitionAttestationInterditeError } from '../domain/etat-attestation.js';
import { RejectAttestationDto } from '../dtos/reject-attestation.dto.js';
import { AttestationRepository } from '../repositories/attestation.repository.js';
import { MotifRefusRepository } from '../repositories/motif-refus.repository.js';
import { ReviewAttestationUseCase } from './attestation.review.js';

/** Décisions sur le schéma réel ; notifications et disque simulés. */
const DOSSIER = join(process.cwd(), 'prisma', 'migrations');

let db: PGlite;
let prisma: PrismaClient;
let motifs: MotifRefusRepository;
let cas: ReviewAttestationUseCase;
let prestataireID: number;
const enregistrer = vi.fn();
const supprimerPdf = vi.fn();

let sequence = 0;
const creer = async () => {
  sequence += 1;
  const { id } = await prisma.attestation.create({
    data: {
      naturePrestation: `Consultation ${sequence}`,
      datePEC: new Date('2026-12-01'),
      attestationPath: `pdf/${sequence}.pdf`,
      prestataireID,
      idpBeneficiaire: 'IDP-1',
    },
  });
  return id;
};

beforeAll(async () => {
  db = new PGlite({ extensions: { btree_gist } });
  for (const migration of readdirSync(DOSSIER).filter((nom) => !nom.endsWith('.toml')).sort()) {
    await db.exec(readFileSync(join(DOSSIER, migration, 'migration.sql'), 'utf8'));
  }
  prisma = new PrismaClient({ adapter: new PrismaPGlite(db) });

  const personne = await prisma.personne.create({
    data: { nom: 'RABE', prenom: 'Hery', dateNaissance: new Date('1990-01-01'), sexe: 'MASCULIN' },
  });
  await prisma.agent.create({
    data: {
      id: personne.id,
      matricule: 1,
      carteProfessionnellePath: 'carte.png',
      dateEntree: new Date('2020-01-01'),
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
      dateDebutConvention: new Date('2026-01-01'),
      dateFinConvention: new Date('2027-01-01'),
      conventionPath: 'convention.pdf',
      lieuID: lieu.id,
      categorieID: categorie.id,
    },
  });
  prestataireID = prestataire.id;

  const service = prisma as unknown as PrismaService;
  motifs = new MotifRefusRepository(service);
  cas = new ReviewAttestationUseCase(
    service,
    new AttestationRepository(service),
    motifs,
    { delete: supprimerPdf } as never,
    { enregistrer, publier: vi.fn() } as never,
  );
}, 60_000);

beforeEach(() => {
  enregistrer.mockReset().mockResolvedValue(undefined);
  supprimerPdf.mockReset().mockResolvedValue(undefined);
});

afterAll(async () => {
  await prisma?.$disconnect();
  await db?.close();
});

describe('ReviewAttestationUseCase', () => {
  it('garde la première formulation d’un même motif et compte ses utilisations', async () => {
    const saisies = ['Pièce manquante', 'piece manquante', 'PIÈCE  MANQUANTE.', 'Contrat suspendu'];
    const retenus: (string | null)[] = [];
    for (const saisie of saisies) {
      retenus.push((await cas.reject(await creer(), saisie)).motifRefus);
    }
    expect(retenus).toEqual(['Pièce manquante', 'Pièce manquante', 'Pièce manquante', 'Contrat suspendu']);
    expect((await motifs.lister()).map(({ libelle, utilisations }) => [libelle, utilisations])).toEqual([
      ['Pièce manquante', 3],
      ['Contrat suspendu', 1],
    ]);
  });

  it('enregistre date et explication, puis supprime le PDF', async () => {
    const id = await creer();
    const refusee = await cas.reject(id, 'Contrat suspendu', 'Depuis le 01/12');
    expect(refusee).toMatchObject({
      statut: 'REFUSEE',
      explicationRefus: 'Depuis le 01/12',
      attestationPath: null,
      dateExpiration: null,
    });
    expect(refusee.dateRefus).toBeInstanceOf(Date);
    expect(supprimerPdf).toHaveBeenCalledExactlyOnceWith(`pdf/${sequence}.pdf`);
  });

  it('un PDF impossible à supprimer n’annule pas le refus', async () => {
    supprimerPdf.mockRejectedValue(new Error('disque'));
    expect((await cas.reject(await creer(), 'Autre')).statut).toBe('REFUSEE');
  });

  it('si le refus échoue, ni le motif créé ni le PDF ne sont touchés', async () => {
    const id = await creer();
    enregistrer.mockRejectedValue(new Error('notification'));
    await expect(cas.reject(id, 'Motif annulé')).rejects.toThrow();
    expect((await motifs.lister()).some((m) => m.libelle === 'Motif annulé')).toBe(false);
    expect((await prisma.attestation.findUniqueOrThrow({ where: { id } })).statut).toBe('EN_ATTENTE');
    expect(supprimerPdf).not.toHaveBeenCalled();
  });

  it('valide avec une expiration, puis interdit le refus', async () => {
    const id = await creer();
    const validee = await cas.approve(id);
    expect(validee.dateExpiration!.getTime()).toBeGreaterThan(validee.dateValidation!.getTime());
    expect(supprimerPdf).not.toHaveBeenCalled();
    await expect(cas.reject(id, 'Trop tard')).rejects.toBeInstanceOf(TransitionAttestationInterditeError);
  });
});

describe('ReviewAttestationUseCase : version consultée (ATT-1)', () => {
  const lire = (id: number) => prisma.attestation.findUniqueOrThrow({ where: { id } });

  it.each(['approve', 'reject'] as const)('%s : refuse une fiche modifiée depuis la lecture', async (decision) => {
    const id = await creer();
    const { updatedAt: vue } = await lire(id);
    await prisma.attestation.update({
      where: { id },
      data: { servicePrestataire: 'Changé', updatedAt: new Date(vue.getTime() + 1000) },
    });
    const decider = (version: Date) =>
      decision === 'approve' ? cas.approve(id, version) : cas.reject(id, 'Motif', null, version);

    await expect(decider(vue)).rejects.toBeInstanceOf(PreconditionFailedException);
    expect((await lire(id)).statut).toBe('EN_ATTENTE');
    expect(enregistrer).not.toHaveBeenCalled();
    expect(supprimerPdf).not.toHaveBeenCalled();

    const { statut } = await decider((await lire(id)).updatedAt);
    expect(statut).toBe(decision === 'approve' ? 'VALIDEE' : 'REFUSEE');
  });

  it('une fiche déjà décidée répond « déjà décidée », pas « modifiée »', async () => {
    const id = await creer();
    const { updatedAt: vue } = await lire(id);
    await cas.approve(id, vue);
    await expect(cas.reject(id, 'Trop tard', null, vue)).rejects.toBeInstanceOf(TransitionAttestationInterditeError);
  });
});

describe('RejectAttestationDto', () => {
  const erreurs = async (corps: object) =>
    (await validate(plainToInstance(RejectAttestationDto, corps))).map((e) => e.property);

  it.each([[{}], [{ motif: '   ' }], [{ motif: '...' }], [{ motif: 12 }], [{ motif: 'x'.repeat(101) }]])(
    'refuse %j',
    async (corps) => {
      expect(await erreurs(corps)).toEqual(['motif']);
    },
  );

  it('accepte un motif seul et vide une explication blanche', async () => {
    const dto = plainToInstance(RejectAttestationDto, { motif: ' Pièce   manquante ', explication: '  ' });
    expect(await validate(dto)).toEqual([]);
    expect(dto).toEqual({ motif: 'Pièce manquante', explication: null });
  });
});
