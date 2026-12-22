import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PrismaPGlite } from 'pglite-prisma-adapter';
import { PrismaClient } from '../../../generated/prisma/client.js';
import { prochainNumeroFamille } from './numero-famille.js';

/** Numéro de conjoint et d'enfant : rang dans la famille de l'agent, sur le schéma réel. */
const DOSSIER = join(process.cwd(), 'prisma', 'migrations');

let db: PGlite;
let prisma: PrismaClient;
let prochaineId = 1;

async function agent(matricule: number): Promise<void> {
  const id = prochaineId++;
  await db.query(
    `INSERT INTO identifiant.personnes (id, nom, prenom, dt_naissance, sexe) VALUES ($1, 'RAKOTO', 'Hery', '1980-01-01', 'masculin')`,
    [id],
  );
  await db.query(
    `INSERT INTO personnel.agents (id, matricule, carte_professionnelle_path, dt_entree, statut_pec, agent_type) VALUES ($1, $2, 'c.png', '2010-01-01', 'agent', 'agent_retraite')`,
    [id, matricule],
  );
}

async function membre(
  type: 'conjoint' | 'enfant',
  agentMatricule: number,
  suppression: string | null = null,
): Promise<number> {
  const numero = await prisma.$transaction((tx) => prochainNumeroFamille(tx, type, agentMatricule));
  const id = prochaineId++;
  await db.query(
    `INSERT INTO identifiant.personnes (id, nom, prenom, dt_naissance, sexe) VALUES ($1, 'RAKOTO', 'Soa', '2010-01-01', 'feminin')`,
    [id],
  );
  await db.query(
    `INSERT INTO personnel.famille_agents (id, agent_matricule, carte_sociale_path) VALUES ($1, $2, 's.png')`,
    [id, agentMatricule],
  );
  const table = type === 'conjoint' ? 'conjoints' : 'enfants';
  const colonne = type === 'conjoint' ? 'num_conjoint' : 'num_enfant';
  await db.query(
    `INSERT INTO personnel.${table} (id, ${colonne}, "suppressionStatut") VALUES ($1, $2, $3)`,
    [id, numero, suppression],
  );
  return numero;
}

beforeAll(async () => {
  db = new PGlite({ extensions: { btree_gist } });
  for (const migration of readdirSync(DOSSIER).filter((nom) => !nom.endsWith('.toml')).sort()) {
    await db.exec(readFileSync(join(DOSSIER, migration, 'migration.sql'), 'utf8'));
  }
  prisma = new PrismaClient({ adapter: new PrismaPGlite(db) });
  await agent(100001);
  await agent(100002);
}, 60_000);

afterAll(async () => {
  await prisma?.$disconnect();
  await db?.close();
});

describe('prochainNumeroFamille', () => {
  it('numérote les enfants de 1 en 1 dans chaque famille, indépendamment des autres agents', async () => {
    expect(await membre('enfant', 100001)).toBe(1);
    expect(await membre('enfant', 100001)).toBe(2);
    expect(await membre('enfant', 100002)).toBe(1);
    expect(await membre('enfant', 100001)).toBe(3);
  });

  it('numérote les conjoints séparément des enfants', async () => {
    expect(await membre('conjoint', 100001)).toBe(1);
    expect(await membre('conjoint', 100002)).toBe(1);
  });

  it('ne réutilise pas le numéro d’un membre supprimé logiquement', async () => {
    await agent(100003);
    expect(await membre('enfant', 100003, 'en_attente')).toBe(1);
    expect(await membre('enfant', 100003)).toBe(2);
  });

  it('dépasse 99 enfants au total dans la base sans bloquer un nouvel agent', async () => {
    await agent(100004);
    for (let i = 0; i < 100; i++) {
      await db.query(
        `INSERT INTO identifiant.personnes (id, nom, prenom, dt_naissance, sexe) VALUES ($1, 'X', 'Y', '2010-01-01', 'feminin')`,
        [prochaineId],
      );
      await db.query(
        `INSERT INTO personnel.famille_agents (id, agent_matricule, carte_sociale_path) VALUES ($1, 100002, 's.png')`,
        [prochaineId],
      );
      await db.query(`INSERT INTO personnel.enfants (id, num_enfant) VALUES ($1, $2)`, [prochaineId, 1000 + i]);
      prochaineId++;
    }
    expect(await membre('enfant', 100004)).toBe(1);
  });
});
