import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Rejoue toutes les migrations Prisma sur un vrai moteur PostgreSQL embarqué
 * (PGlite) puis vérifie le comportement des triggers de journalisation.
 */
const DOSSIER = join(process.cwd(), 'prisma', 'migrations');

let db: PGlite;

type Ligne = {
  schema_cible: string;
  table_cible: string;
  identifiant_ligne: string;
  operation: string;
  action_metier: string | null;
  champs_modifies: string[];
  utilisateur_id: number;
  transaction_id: string;
  anciennes_valeurs: Record<string, unknown> | null;
  nouvelles_valeurs: Record<string, unknown> | null;
};

const journal = async (): Promise<Ligne[]> =>
  (
    await db.query<Ligne>(
      `SELECT schema_cible, table_cible, identifiant_ligne, operation::text AS operation,
              action_metier, champs_modifies, utilisateur_id, transaction_id::text AS transaction_id,
              anciennes_valeurs, nouvelles_valeurs
         FROM journalisation.journal_actions ORDER BY id`,
    )
  ).rows;

const dernier = async (): Promise<Ligne> => (await journal()).at(-1)!;

beforeAll(async () => {
  db = new PGlite({ extensions: { btree_gist } });
  const migrations = readdirSync(DOSSIER)
    .filter((nom) => !nom.endsWith('.toml'))
    .sort();
  for (const migration of migrations) {
    await db.exec(readFileSync(join(DOSSIER, migration, 'migration.sql'), 'utf8'));
  }
  await db.exec(
    `INSERT INTO utilisateur.utilisateur (id, nom) VALUES (7, 'Andrews R.')`,
  );
}, 60_000);

afterAll(async () => {
  await db.close();
});

describe('journalisation — triggers PostgreSQL', () => {
  it('active le trigger sur les 25 tables suivies', async () => {
    const { rows } = await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM pg_trigger WHERE tgname = 'journaliser'`,
    );
    expect(rows[0].n).toBe(25);
  });

  it('journalise une création avec l’acteur updated_by et l’action métier', async () => {
    await db.exec(`
      BEGIN;
      SELECT set_config('journal.action', 'Création d''un lieu', true);
      INSERT INTO pec.lieux (id, nom, created_by, updated_by) VALUES (100, 'Antsirabe', 7, 7);
      COMMIT;`);
    expect(await dernier()).toMatchObject({
      schema_cible: 'pec',
      table_cible: 'lieux',
      identifiant_ligne: '100',
      operation: 'CREATION',
      action_metier: "Création d'un lieu",
      utilisateur_id: 7,
      anciennes_valeurs: null,
    });
  });

  it('journalise une modification avec les seuls champs métier modifiés', async () => {
    await db.exec(
      `UPDATE pec.lieux SET nom = 'Antsirabe I', updated_by = 7, updated_at = now() WHERE id = 100`,
    );
    const ligne = await dernier();
    expect(ligne.operation).toBe('MODIFICATION');
    expect(ligne.champs_modifies).toEqual(['nom']);
    expect(ligne.anciennes_valeurs?.nom).toBe('Antsirabe');
    expect(ligne.nouvelles_valeurs?.nom).toBe('Antsirabe I');
    expect(ligne.action_metier).toBeNull();
  });

  it('ignore une mise à jour sans changement métier', async () => {
    const avant = (await journal()).length;
    await db.exec(`UPDATE pec.lieux SET updated_at = now() WHERE id = 100`);
    expect((await journal()).length).toBe(avant);
  });

  it.each([
    [null, 'en_attente', 'DEMANDE_SUPPRESSION'],
    ['en_attente', null, 'SUPPRESSION_REFUSEE'],
    [null, 'en_attente', 'DEMANDE_SUPPRESSION'],
    ['en_attente', 'rejete', 'SUPPRESSION_APPROUVEE'],
  ])(
    'classe le passage du statut %s → %s en %s',
    async (_avant, apres, operation) => {
      const valeur = apres === null ? 'NULL' : `'${apres}'`;
      await db.exec(
        `UPDATE pec.lieux SET "suppressionStatut" = ${valeur} WHERE id = 100`,
      );
      expect((await dernier()).operation).toBe(operation);
    },
  );

  it('identifie une clé primaire textuelle ou composite', async () => {
    await db.exec(`
      CREATE TABLE public.codes (
        domaine text, code text, libelle text, updated_by int,
        PRIMARY KEY (domaine, code)
      );
      SELECT journalisation.activer('public.codes');
      INSERT INTO public.codes VALUES ('agence', 'A01', 'Analakely', NULL);`);
    expect(await dernier()).toMatchObject({
      schema_cible: 'public',
      table_cible: 'codes',
      identifiant_ligne: 'agence:A01',
      utilisateur_id: 0,
    });
  });

  it('trace une suppression physique avec l’acteur transmis', async () => {
    await db.exec(`
      BEGIN;
      SELECT set_config('journal.acteur', '7', true);
      DELETE FROM public.codes WHERE code = 'A01';
      COMMIT;`);
    expect(await dernier()).toMatchObject({
      operation: 'SUPPRESSION_PHYSIQUE',
      identifiant_ligne: 'agence:A01',
      utilisateur_id: 7,
      nouvelles_valeurs: null,
    });
  });

  it('regroupe les écritures d’une même transaction', async () => {
    await db.exec(`
      BEGIN;
      INSERT INTO pec.lieux (id, nom) VALUES (101, 'Fianarantsoa');
      INSERT INTO pec.lieux (id, nom) VALUES (102, 'Toamasina');
      COMMIT;`);
    const [a, b] = (await journal()).slice(-2);
    expect(a.transaction_id).toBe(b.transaction_id);
  });

  it('refuse toute modification ou suppression du journal', async () => {
    await expect(
      db.exec(`UPDATE journalisation.journal_actions SET action_metier = 'x'`),
    ).rejects.toThrow(/ajout seul/);
    await expect(
      db.exec(`DELETE FROM journalisation.journal_actions`),
    ).rejects.toThrow(/ajout seul/);
    await expect(
      db.exec(`TRUNCATE journalisation.journal_actions`),
    ).rejects.toThrow(/ajout seul/);
  });

  it('refuse l’activation d’une table sans clé primaire', async () => {
    await db.exec(`CREATE TABLE public.sans_cle (x int)`);
    await expect(
      db.exec(`SELECT journalisation.activer('public.sans_cle')`),
    ).rejects.toThrow(/clé primaire/);
  });
});
