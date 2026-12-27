import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import { NotFoundException } from '@nestjs/common';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PrismaPGlite } from 'pglite-prisma-adapter';
import { periodeMois } from '../../common/utils/periode-mois.js';
import { PrismaClient } from '../../generated/prisma/client.js';
import type { PrismaService } from '../../infrastructure/prisma/prisma.service.js';
import { StatistiquesRepository } from './repositories/statistiques.repository.js';
import { StatistiquesService } from './statistiques.service.js';
import { StatistiquesController } from './statistiques.controller.js';

/** Statistiques calculées sur le schéma réel. « Aujourd'hui » est le 20/03/2026. */
const DOSSIER = join(process.cwd(), 'prisma', 'migrations');
const AUJOURDHUI = '2026-03-20';

let db: PGlite;
let prisma: PrismaClient;
let depot: StatistiquesRepository;
const lire = (du: string, au: string) => depot.attestations(periodeMois(du, au), AUJOURDHUI);

beforeAll(async () => {
  db = new PGlite({ extensions: { btree_gist } });
  for (const m of readdirSync(DOSSIER).filter((nom) => !nom.endsWith('.toml')).sort()) {
    await db.exec(readFileSync(join(DOSSIER, m, 'migration.sql'), 'utf8'));
  }
  await db.exec(`
    SET TIME ZONE 'UTC';
    INSERT INTO pec.lieux (id, nom) VALUES (1, 'Antsirabe'), (2, 'Toliara');
    INSERT INTO pec.categories_prestataire (id, nom) VALUES (1, 'Clinique');
    INSERT INTO pec.prestataires (id, nom, adresse, status_prestataire, nif, stat,
      dt_debut_convention, dt_fin_convention, convention_path, lieu_id, categorie_id, "suppressionStatut")
    VALUES (1, 'Clinique du Lac', 'a', 'privee', 'N1', 'S1', '2025-01-01', '2027-01-01', 'c', 1, 1, NULL),
           (2, 'Hôpital', 'a', 'privee', 'N2', 'S2', '2025-01-01', '2027-01-01', 'c', 1, 1, NULL),
           (3, 'Cabinet récent', 'a', 'privee', 'N3', 'S3', '2026-02-01', '2027-01-01', 'c', 2, 1, NULL),
           (4, 'Prestataire supprimé', 'a', 'privee', 'N4', 'S4', '2025-01-01', '2027-01-01', 'c', 1, 1, 'rejete');
    INSERT INTO pec.prestations (id, nom, cle)
    VALUES (1, 'Consultation', 'consultation'), (2, 'Radiologie', 'radiologie'), (3, 'Chirurgie', 'chirurgie');
    -- Radiologie : aussi couverte par un prestataire supprimé, qui ne compte pas.
    INSERT INTO pec.prestataire_prestations (prestataire_id, prestation_id)
    VALUES (1, 1), (1, 2), (2, 1), (3, 1), (3, 3), (4, 2);
    INSERT INTO pec.motifs_refus (id, libelle, cle) VALUES (1, 'Pièce manquante', 'piece manquante');

    INSERT INTO identifiant.personnes (id, nom, prenom, dt_naissance, sexe)
    VALUES (1, 'RABE', 'Hery', '1980-01-01', 'masculin'), (2, 'RABE', 'Aina', '1982-01-01', 'feminin'),
           (3, 'ZAFY', 'Soa', '2010-01-01', 'feminin'), (4, 'ANDRY', 'Lala', '2011-01-01', 'feminin');
    INSERT INTO personnel.agents (id, matricule, carte_professionnelle_path, dt_entree, statut_pec, agent_type)
    VALUES (1, 1, 'c', '2000-01-01', 'agent', 'agent_retraite');
    INSERT INTO personnel.famille_agents (id, carte_sociale_path, agent_matricule) VALUES (2, 'c', 1), (3, 'c', 1), (4, 'c', 1);
    INSERT INTO personnel.conjoints (id, num_conjoint) VALUES (2, 1);
    INSERT INTO personnel.enfants (id, num_enfant) VALUES (3, 1), (4, 2);
    INSERT INTO pec.beneficiaires (id, idp, "suppressionStatut")
    VALUES (1, 'A1', NULL), (2, 'C1', NULL), (3, 'E1', NULL), (4, 'E2', 'en_attente');

    INSERT INTO pec.attestations (beneficiaire_id, prestataire_id, prestation_id, nature_prestation, dt_pec, created_at, statut,
      dt_validation, dt_expiration, dt_utilisation, dt_refus, motif_refus_id, "suppressionStatut")
    VALUES
      -- Avant la période : 31/12/2025 à 23 h 59 à Antananarivo.
      ('A1', 1, 1, 'x', '2026-01-01', '2025-12-31 20:59:59', 'en_attente', NULL, NULL, NULL, NULL, NULL, NULL),
      -- Premier instant de janvier à Antananarivo. Utilisée le dernier jour valable : à temps.
      ('A1', 1, 1, 'Consultation', '2026-01-02', '2025-12-31 21:00:00', 'validee', '2026-01-01', '2026-01-31', '2026-01-31', NULL, NULL, NULL),
      -- Utilisée un jour trop tard.
      ('A1', 1, 2, 'Radiologie', '2026-01-03', '2026-01-10', 'validee', '2026-01-10', '2026-02-09', '2026-02-10', NULL, NULL, NULL),
      ('C1', 2, 1, 'Consultation', '2026-01-04', '2026-01-15', 'refusee', NULL, NULL, NULL, '2026-01-16', 1, NULL),
      ('C1', 2, 1, 'Consultation', '2026-01-05', '2026-01-16', 'refusee', NULL, NULL, NULL, NULL, NULL, NULL),
      -- Aucune demande en février.
      -- Dernier jour de validité aujourd'hui : encore valable.
      ('A1', 1, 1, 'Consultation', '2026-03-01', '2026-03-01', 'validee', '2026-02-18', '2026-03-20', NULL, NULL, NULL, NULL),
      -- Périmée depuis hier.
      ('A1', 2, 1, 'Consultation', '2026-03-02', '2026-03-01', 'validee', '2026-02-17', '2026-03-19', NULL, NULL, NULL, NULL),
      -- Ancien texte libre ; dernière seconde de mars à Antananarivo ; utilisation future.
      ('C1', 1, NULL, 'Lunettes', '2026-03-03', '2026-03-31 20:59:59', 'validee', '2026-03-31', '2026-04-30', '2026-04-05', NULL, NULL, NULL),
      -- Avril, puis deux attestations en cours de suppression ou supprimées.
      ('A1', 1, 1, 'Consultation', '2026-04-01', '2026-03-31 21:00:00', 'en_attente', NULL, NULL, NULL, NULL, NULL, NULL),
      ('A1', 1, 1, 'Consultation', '2026-01-08', '2026-01-08', 'en_attente', NULL, NULL, NULL, NULL, NULL, 'en_attente'),
      ('A1', 1, 1, 'Consultation', '2026-01-09', '2026-01-09', 'en_attente', NULL, NULL, NULL, NULL, NULL, 'rejete');
  `);
  prisma = new PrismaClient({ adapter: new PrismaPGlite(db) });
  depot = new StatistiquesRepository(prisma as unknown as PrismaService);
}, 60_000);

afterAll(async () => {
  await prisma?.$disconnect();
  await db?.close();
});

it('compte les demandes de la période, à l’heure d’Antananarivo, sans les suppressions', async () => {
  const { synthese } = await lire('2026-01', '2026-03');
  expect(synthese).toEqual({
    demandees: 7, enAttente: 0, validees: 5, refusees: 2, utilisees: 3,
    enRetard: 1, perimees: 1, personnes: 2, beneficiaires: 3,
  });
});

it('montre un mois sans demande avec 0 et compte chaque personne une fois par mois', async () => {
  const { mois } = await lire('2026-01', '2026-03');
  expect(mois).toEqual([
    { mois: '2026-01', demandees: 4, personnes: 2 },
    { mois: '2026-02', demandees: 0, personnes: 0 },
    { mois: '2026-03', demandees: 3, personnes: 2 },
  ]);
});

it('classe les prestations par demandes, « Non rattachée » en dernier, et groupe les refus par motif', async () => {
  const { prestations, motifsRefus } = await lire('2026-01', '2026-03');
  expect(prestations).toEqual([
    { id: 1, nom: 'Consultation', demandees: 5, utilisees: 1, refusees: 2, enRetard: 0 },
    { id: 2, nom: 'Radiologie', demandees: 1, utilisees: 1, refusees: 0, enRetard: 1 },
    { id: null, nom: null, demandees: 1, utilisees: 1, refusees: 0, enRetard: 0 },
  ]);
  expect(motifsRefus).toEqual([
    { libelle: 'Pièce manquante', nombre: 1 },
    { libelle: null, nombre: 1 },
  ]);
});

it('détaille chaque prestataire actif, même sans demande, et ce que lui seul couvre dans sa ville', async () => {
  const { prestataires } = await lire('2026-01', '2026-03');
  expect(prestataires.map(({ nom, demandees, utilisees, personnes, refusees, recent, seulPour }) => [
    nom, demandees, utilisees, personnes, refusees, recent, seulPour,
  ])).toEqual([
    ['Clinique du Lac', 4, 3, 2, 0, false, ['Radiologie']],
    ['Cabinet récent', 0, 0, 0, 0, true, ['Chirurgie', 'Consultation']],
    ['Hôpital', 3, 0, 2, 2, false, []],
  ]);
  expect(prestataires[0].prestations).toEqual([
    { id: 1, demandees: 2, utilisees: 1, refusees: 0, personnes: 1 },
    { id: 2, demandees: 1, utilisees: 1, refusees: 0, personnes: 1 },
    { id: null, demandees: 1, utilisees: 1, refusees: 0, personnes: 1 },
  ]);
  // Prestations couvertes, jamais demandées.
  expect(prestataires[1].prestations.map(({ id, demandees }) => [id, demandees])).toEqual([[1, 0], [3, 0]]);
});

it('ajoute l’avis et ne renvoie pas le champ interne', async () => {
  const { prestataires } = await new StatistiquesController(depot, new StatistiquesService(depot)).attestations({ du: '2026-01', au: '2026-03' });
  expect(prestataires.find(({ nom }) => nom === 'Hôpital')).toMatchObject({ avis: 'A_EXAMINER' });
  expect(prestataires[0]).toMatchObject({ avis: 'A_GARDER' });
  expect(prestataires[0]).not.toHaveProperty('recent');
});

it('renvoie des listes vides et des zéros sur une période sans demande', async () => {
  const { synthese, mois, prestations, motifsRefus } = await lire('2024-12', '2025-01');
  expect(synthese).toMatchObject({ demandees: 0, personnes: 0, beneficiaires: 3 });
  expect(mois.map((m) => m.mois)).toEqual(['2024-12', '2025-01']);
  expect([prestations, motifsRefus]).toEqual([[], []]);
});

it('résume chaque bénéficiaire actif par nom, même sans demande', async () => {
  expect(await depot.beneficiaires(periodeMois('2026-01', '2026-03'))).toEqual([
    { idp: 'C1', nom: 'RABE', prenom: 'Aina', type: 'CONJOINT', demandees: 3, utilisees: 1, refusees: 2, prestation: 'Consultation', derniereDemande: '2026-03-31' },
    { idp: 'A1', nom: 'RABE', prenom: 'Hery', type: 'AGENT', demandees: 4, utilisees: 2, refusees: 0, prestation: 'Consultation', derniereDemande: '2026-03-01' },
    { idp: 'E1', nom: 'ZAFY', prenom: 'Soa', type: 'ENFANT', demandees: 0, utilisees: 0, refusees: 0, prestation: null, derniereDemande: null },
  ]);
});

it('détaille un bénéficiaire par prestation et prestataire, la plus demandée d’abord', async () => {
  const detail = await depot.beneficiaire('A1', periodeMois('2026-01', '2026-03'));
  expect(detail).toMatchObject({ nom: 'RABE', prenom: 'Hery', type: 'AGENT' });
  expect(detail!.lignes).toEqual([
    { prestation: 'Consultation', prestataireId: 1, prestataire: 'Clinique du Lac', ville: 'Antsirabe', demandees: 2, utilisees: 1, refusees: 0, derniereDemande: '2026-03-01' },
    { prestation: 'Consultation', prestataireId: 2, prestataire: 'Hôpital', ville: 'Antsirabe', demandees: 1, utilisees: 0, refusees: 0, derniereDemande: '2026-03-01' },
    { prestation: 'Radiologie', prestataireId: 1, prestataire: 'Clinique du Lac', ville: 'Antsirabe', demandees: 1, utilisees: 1, refusees: 0, derniereDemande: '2026-01-10' },
  ]);
  expect((await depot.beneficiaire('E1', periodeMois('2026-01', '2026-03')))!.lignes).toEqual([]);
});

it('répond 404 pour un bénéficiaire inconnu ou en attente de suppression', async () => {
  const controleur = new StatistiquesController(depot, new StatistiquesService(depot));
  for (const idp of ['INCONNU', 'E2']) {
    await expect(controleur.beneficiaire(idp, { du: '2026-01', au: '2026-03' })).rejects.toThrow(NotFoundException);
  }
});

it.each(['en_attente', 'rejete'])('masque une prestation %s partout, sans perdre ses demandes', async (statut) => {
  await db.exec(`UPDATE pec.prestations SET "suppressionStatut" = '${statut}' WHERE id = 1`);
  try {
    const periode = periodeMois('2026-01', '2026-03');
    const general = await lire('2026-01', '2026-03');
    expect(general.synthese.demandees).toBe(7);
    expect(general.prestations.map(({ id, nom, demandees }) => [id, nom, demandees])).toEqual([
      [2, 'Radiologie', 1],
      [null, null, 6],
    ]);
    expect(general.prestataires[0].prestations.map(({ id, demandees }) => [id, demandees])).toEqual([[2, 1], [null, 3]]);
    const [aina, hery] = await depot.beneficiaires(periode);
    expect([aina.prestation, aina.demandees, hery.prestation, hery.demandees]).toEqual([null, 3, 'Radiologie', 4]);
    const detail = await depot.beneficiaire('A1', periode);
    expect(detail!.lignes.map(({ prestation, prestataire, demandees }) => [prestation, prestataire, demandees])).toEqual([
      ['Radiologie', 'Clinique du Lac', 1],
      [null, 'Clinique du Lac', 2],
      [null, 'Hôpital', 1],
    ]);
    expect(JSON.stringify([general, aina, hery, detail])).not.toContain('Consultation');
  } finally {
    await db.exec('UPDATE pec.prestations SET "suppressionStatut" = NULL WHERE id = 1');
  }
});

it('refuse une période inversée ou de plus de 12 mois', () => {
  expect(() => periodeMois('2026-02', '2026-01')).toThrow('Le mois de fin doit suivre le mois de début.');
  expect(() => periodeMois('2025-12', '2026-12')).toThrow('La période est limitée à 12 mois.');
  expect(periodeMois('2025-12', '2026-11').mois).toHaveLength(12);
});

it('crée les deux droits', async () => {
  expect(await prisma.permission.count({ where: { module: 'statistiques' } })).toBe(2);
});
