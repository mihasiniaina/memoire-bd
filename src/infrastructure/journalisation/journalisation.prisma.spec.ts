import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import { ClsServiceManager } from 'nestjs-cls';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PrismaPGlite } from 'pglite-prisma-adapter';
import { PrismaClient } from '../../generated/prisma/client.js';
import { SuppressionStatut } from '../../generated/prisma/enums.js';
import { AuditContextService } from '../audit/audit-context.service.js';
import { installerExtensions } from '../prisma/prisma.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { DemandeSuppressionService } from '../../modules/suppression/demande-suppression.service.js';
import { DemandeDejaTraiteeError } from '../../modules/suppression/domain/suppression.errors.js';

vi.hoisted(() => {
  process.env.NODE_ENV = 'development';
});

/**
 * Chaîne complète : client Prisma avec les extensions de l'application
 * (journal, audit, soft-delete) → set_config → trigger PostgreSQL → journal.
 */
const DOSSIER = join(process.cwd(), 'prisma', 'migrations');
const cls = ClsServiceManager.getClsService();
const audit = new AuditContextService(cls);

let db: PGlite;
let prisma: PrismaClient & Record<string, any>;
let suppression: DemandeSuppressionService;

type Ligne = {
  table_cible: string;
  identifiant_ligne: string;
  operation: string;
  action_metier: string | null;
  utilisateur_id: number;
  transaction_id: string;
};

const journal = async (): Promise<Ligne[]> =>
  (
    await db.query<Ligne>(
      `SELECT table_cible, identifiant_ligne, operation::text AS operation,
              action_metier, utilisateur_id, transaction_id::text AS transaction_id
         FROM journalisation.journal_actions ORDER BY id`,
    )
  ).rows;

/** Exécute `fn` comme une requête HTTP authentifiée sur une route annotée. */
const enRequete = <T>(acteur: number, action: string, fn: () => Promise<T>) =>
  cls.run(async () => {
    audit.setActorId(acteur);
    audit.setAction(action);
    return fn();
  });

beforeAll(async () => {
  db = new PGlite({ extensions: { btree_gist } });
  for (const migration of readdirSync(DOSSIER)
    .filter((nom) => !nom.endsWith('.toml'))
    .sort()) {
    await db.exec(readFileSync(join(DOSSIER, migration, 'migration.sql'), 'utf8'));
  }
  // L'adaptateur de test lit les timestamptz comme de l'UTC : session en UTC.
  await db.exec(`SET TIME ZONE 'UTC'`);
  await db.exec(`INSERT INTO utilisateur.utilisateur (id, nom) VALUES (7, 'Andrews R.'), (8, 'Approbateur')`);
  prisma = installerExtensions(
    new PrismaClient({ adapter: new PrismaPGlite(db) }),
    audit,
  ) as PrismaClient & Record<string, any>;
  suppression = new DemandeSuppressionService(prisma as unknown as PrismaService);
}, 60_000);

afterAll(async () => {
  await prisma?.$disconnect();
  await db?.close();
});

describe('journalisation — chaîne Prisma → trigger', () => {
  it('écriture isolée : libellé, acteur et colonnes d’audit', async () => {
    const lieu = await enRequete(7, 'Création d’un lieu', () =>
      prisma.lieu.create({ data: { nom: 'Antsirabe' } }),
    );
    expect(lieu.createdBy).toBe(7);
    expect((await journal()).at(-1)).toMatchObject({
      table_cible: 'lieux',
      identifiant_ligne: String(lieu.id),
      operation: 'CREATION',
      action_metier: 'Création d’un lieu',
      utilisateur_id: 7,
    });
  });

  it('transaction interactive : même libellé et même transaction', async () => {
    await enRequete(7, 'Import de lieux', () =>
      prisma.$transaction(async (tx: any) => {
        await tx.lieu.create({ data: { nom: 'Fianarantsoa' } });
        await tx.lieu.create({ data: { nom: 'Toamasina' } });
      }),
    );
    const [a, b] = (await journal()).slice(-2);
    expect(a.action_metier).toBe('Import de lieux');
    expect(b.action_metier).toBe('Import de lieux');
    expect(a.transaction_id).toBe(b.transaction_id);
  });

  it('suppression logique avec approbation', async () => {
    const lieu = await prisma.lieu.create({ data: { nom: 'Mahajanga' } });
    const demande = await enRequete(7, 'Demande de suppression d’un lieu', () =>
      suppression.demander({
        modele: 'lieu',
        identifiant: String(lieu.id),
        motif: 'Doublon',
        demandeurId: 7,
      }),
    );
    await enRequete(8, 'Approbation d’une demande de suppression', () =>
      suppression.approuver(demande.id, 8),
    );
    const [demandee, approuvee] = (await journal()).slice(-2);
    expect(demandee).toMatchObject({
      operation: 'DEMANDE_SUPPRESSION',
      action_metier: 'Demande de suppression d’un lieu',
      utilisateur_id: 7,
    });
    expect(approuvee).toMatchObject({
      operation: 'SUPPRESSION_APPROUVEE',
      action_metier: 'Approbation d’une demande de suppression',
      utilisateur_id: 8,
    });
  });

  it('un refus ne restaure pas une suppression déjà validée', async () => {
    const lieu = await prisma.lieu.create({ data: { nom: 'Toliara' } });
    const demande = await suppression.demander({
      modele: 'lieu',
      identifiant: String(lieu.id),
      motif: 'Doublon',
      demandeurId: 7,
    });
    await suppression.approuver(demande.id, 8);
    await expect(suppression.rejeter(demande.id, 8)).rejects.toBeInstanceOf(
      DemandeDejaTraiteeError,
    );
    const { rows } = await db.query<{ statut: string }>(
      `SELECT "suppressionStatut"::text AS statut FROM pec.lieux WHERE id = $1`,
      [lieu.id],
    );
    expect(rows[0].statut).toBe(SuppressionStatut.REJETE.toLowerCase());
  });

  it('suppression physique : acteur transmis par journal.acteur', async () => {
    const role = await prisma.role.create({ data: { code: 'TMP', nom: 'Temporaire' } });
    await enRequete(7, 'Supprimer un rôle non attribué', () =>
      prisma.role.delete({ where: { id: role.id } }),
    );
    expect((await journal()).at(-1)).toMatchObject({
      table_cible: 'roles',
      operation: 'SUPPRESSION_PHYSIQUE',
      action_metier: 'Supprimer un rôle non attribué',
      utilisateur_id: 7,
    });
  });

  it('hors requête : utilisateur SYSTEME et aucun libellé', async () => {
    await prisma.lieu.create({ data: { nom: 'Script' } });
    expect((await journal()).at(-1)).toMatchObject({
      operation: 'CREATION',
      action_metier: null,
      utilisateur_id: 0,
    });
  });

  it('le libellé ne fuit pas d’une requête à l’autre', async () => {
    await enRequete(7, 'Première action', () =>
      prisma.lieu.create({ data: { nom: 'A' } }),
    );
    await cls.run(async () => {
      audit.setActorId(7);
      await prisma.lieu.create({ data: { nom: 'B' } });
    });
    expect((await journal()).at(-1)?.action_metier).toBeNull();
  });
});
