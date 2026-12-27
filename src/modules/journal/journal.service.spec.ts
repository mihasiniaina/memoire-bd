import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import { ClsServiceManager } from 'nestjs-cls';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PrismaPGlite } from 'pglite-prisma-adapter';
import { PrismaClient } from '../../generated/prisma/client.js';
import { AuditContextService } from '../../infrastructure/audit/audit-context.service.js';
import { installerExtensions } from '../../infrastructure/prisma/prisma.service.js';
import { JournalService } from './journal.service.js';
import { detailLisible, regrouper } from './presentation/journal-formatter.js';
import { JournalPdfService } from './services/journal-pdf.service.js';

const DOSSIER = join(process.cwd(), 'prisma', 'migrations');
const cls = ClsServiceManager.getClsService();
const audit = new AuditContextService(cls);

let db: PGlite;
let prisma: PrismaClient & Record<string, any>;
let service: JournalService;

const enRequete = <T>(action: string, fn: () => Promise<T>) =>
  cls.run(async () => {
    audit.setActorId(7);
    audit.setAction(action);
    return fn();
  });

/** Mois courant au format AAAA-MM, dans le fuseau de Madagascar. */
const moisCourant = () =>
  new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 7);

beforeAll(async () => {
  db = new PGlite({ extensions: { btree_gist } });
  for (const migration of readdirSync(DOSSIER)
    .filter((nom) => !nom.endsWith('.toml'))
    .sort()) {
    await db.exec(readFileSync(join(DOSSIER, migration, 'migration.sql'), 'utf8'));
  }
  // L'adaptateur de test lit les timestamptz comme de l'UTC : session en UTC.
  await db.exec(`SET TIME ZONE 'UTC'`);
  await db.exec(`INSERT INTO utilisateur.utilisateur (id, nom) VALUES (7, 'Andrews R.')`);
  prisma = installerExtensions(
    new PrismaClient({ adapter: new PrismaPGlite(db) }),
    audit,
  ) as PrismaClient & Record<string, any>;
  service = new JournalService(prisma as never);

  const lieu = await enRequete('Création d’un lieu', () =>
    prisma.lieu.create({ data: { nom: 'Antsirabe' } }),
  );
  const categorie = await enRequete('Création d’une catégorie de prestataire', () =>
    prisma.categoriePrestataire.create({ data: { nom: 'Clinique' } }),
  );
  const prestataire = await enRequete('Création d’un prestataire', () =>
    prisma.prestataire.create({
      data: {
        nom: 'Clinique Saint-Luc',
        adresse: 'Lot II A 12',
        statut: 'PRIVE',
        nif: 'NIF-1',
        stat: 'STAT-1',
        dateDebutConvention: new Date('2026-01-01'),
        dateFinConvention: new Date('2026-12-31'),
        conventionPath: 'conventions/1.pdf',
        lieuID: lieu.id,
        categorieID: categorie.id,
      },
    }),
  );
  await enRequete('Modification d’un prestataire', () =>
    prisma.prestataire.update({
      where: { id: prestataire.id },
      data: { adresse: 'Lot IV B 3' },
    }),
  );
}, 60_000);

afterAll(async () => {
  await prisma?.$disconnect();
  await db?.close();
});

describe('JournalService', () => {
  it('résume une période avec les totaux et les noms d’action de la liste', async () => {
    const mois = moisCourant();
    const [resume, page] = await Promise.all([service.resumer(mois, mois), service.lister(mois, mois, 1, 50)]);
    expect(resume.total).toBe(page.total);
    const attendu = new Map<string, number>();
    for (const { action } of page.actions) attendu.set(action, (attendu.get(action) ?? 0) + 1);
    expect(new Map(resume.parAction.map(({ libelle, nombre }) => [libelle, nombre]))).toEqual(attendu);
    expect(resume.parUtilisateur).toEqual([{ libelle: 'Andrews R.', nombre: 4 }, { libelle: 'SYSTEME', nombre: 1 }]);
    expect(resume.parJour.reduce((somme, { nombre }) => somme + nombre, 0)).toBe(page.total);
  });

  it('résume une période vide', async () => {
    expect(await service.resumer('2020-01', '2020-02')).toEqual({
      periode: 'de janvier 2020 à février 2020', total: 0, parUtilisateur: [], parAction: [], parJour: [],
    });
  });

  it('liste les actions de la plus récente à la plus ancienne, sans identifiant', async () => {
    const mois = moisCourant();
    const page = await service.lister(mois, mois, 1, 50);

    // L'utilisateur de test, inséré sans contexte, illustre le libellé de secours.
    expect(page.total).toBe(5);
    expect(page.actions.map((a) => a.action)).toEqual([
      'Modification d’un prestataire',
      'Création d’un prestataire',
      'Création d’une catégorie de prestataire',
      'Création d’un lieu',
      'Création : Utilisateur',
    ]);
    expect(page.actions[4].utilisateur).toBe('SYSTEME');

    const [modification, creation] = page.actions;
    expect(modification.utilisateur).toBe('Andrews R.');
    expect(modification.details).toEqual([
      {
        operation: 'Modification',
        element: 'Prestataire',
        designation: 'Clinique Saint-Luc',
        modifications: [{ champ: 'Adresse', avant: 'Lot II A 12', apres: 'Lot IV B 3' }],
      },
    ]);

    const champs = Object.fromEntries(
      creation.details[0].modifications.map((m) => [m.champ, m.apres]),
    );
    expect(champs).toMatchObject({
      Lieu: 'Antsirabe',
      Catégorie: 'Clinique',
      'Début de convention': '01/01/2026',
      Convention: 'Document joint',
    });
    expect(JSON.stringify(page)).not.toMatch(/"(created_by|updated_by|lieu_id)"/);
  });

  it('lit les dates du journal sans décalage horaire', async () => {
    const ligne = await prisma.journalAction.findFirst({ orderBy: { id: 'desc' } });
    expect(Math.abs(ligne!.dateAction.getTime() - Date.now())).toBeLessThan(60_000);
  });

  it('pagine par action métier', async () => {
    const mois = moisCourant();
    const page2 = await service.lister(mois, mois, 2, 3);
    expect(page2.actions.map((a) => a.action)).toEqual([
      'Création d’un lieu',
      'Création : Utilisateur',
    ]);
  });

  it('nomme « Ajout » et « Retrait » les prestations d’un prestataire', () => {
    const libelle = (tableCible: string, operation: 'CREATION' | 'SUPPRESSION_PHYSIQUE') =>
      detailLisible(
        { schemaCible: 'pec', tableCible, operation, champsModifies: [], anciennesValeurs: {}, nouvellesValeurs: {} } as never,
        new Map(),
      ).operation;
    expect(libelle('prestataire_prestations', 'CREATION')).toBe('Ajout');
    expect(libelle('prestataire_prestations', 'SUPPRESSION_PHYSIQUE')).toBe('Retrait');
    expect(libelle('prestations', 'SUPPRESSION_PHYSIQUE')).toBe('Suppression définitive');
  });

  it('remplace le libellé technique des anciennes connexions', () => {
    const action = (actionMetier: string) =>
      regrouper(
        [{ actionMetier, dateAction: new Date(), transactionId: 1n, utilisateurNom: 'A', schemaCible: 'utilisateur', tableCible: 'utilisateur', operation: 'MODIFICATION', champsModifies: [], anciennesValeurs: {}, nouvellesValeurs: {} } as never],
        new Map(),
      )[0].action;
    expect(action('Callback OIDC et création de la session BFF')).toBe('Connexion à l’application');
    expect(action('Nommer un super admin')).toBe('Nommer un super admin');
  });

  it('valide la période', () => {
    expect(() => service.periode('2026-12', '2026-11')).toThrow(/suivre/);
    expect(() => service.periode('2025-01', '2026-01')).toThrow(/12 mois/);
    expect(service.periode('2026-11', '2026-12').lisible.libelle).toBe(
      'de novembre 2026 à décembre 2026',
    );
    expect(service.periode('2026-12', '2026-12').lisible.libelle).toBe(
      'de décembre 2026',
    );
  });

  it('ne renvoie rien hors période', async () => {
    const page = await service.lister('2020-01', '2020-02', 1, 50);
    expect(page).toMatchObject({ total: 0, actions: [] });
  });

  it('produit le HTML du PDF', async () => {
    const mois = moisCourant();
    const { periode, actions } = await service.exporter(mois, mois);
    const html = await new JournalPdfService().rendreHtml(periode, actions);
    expect(html).toContain('Journal des actions');
    expect(html).toContain('Création d’un prestataire');
    expect(html).toContain('Lot IV B 3');
  });
});
