import { ClsService, ClsServiceManager } from 'nestjs-cls';
import { AuditContextService } from './audit-context.service.js';
import {
  createAuditExtension,
  MODELES_AUDITES,
} from './audit.extension.js';

vi.hoisted(() => {
  process.env.NODE_ENV = 'development';
});

type Hook = (p: {
  model: string;
  operation: string;
  args: Record<string, unknown>;
  query: (a: unknown) => unknown;
}) => Promise<unknown>;

/** Capture le hook $allOperations sans base de données. */
function hook(acteur: number | undefined): Hook {
  let definition: any;
  const base = { $extends: (d: unknown) => ((definition = d), base) };
  createAuditExtension(base as never, () => acteur);
  return definition.query.$allModels.$allOperations;
}

const executer = (h: Hook, model: string, operation: string, args: object) =>
  h({ model, operation, args: { ...args }, query: async (a) => a }) as Promise<
    Record<string, any>
  >;

describe('createAuditExtension', () => {
  it('détecte les modèles audités depuis le schéma', () => {
    expect(MODELES_AUDITES.has('Lieu')).toBe(true);
    expect(MODELES_AUDITES.has('Utilisateur')).toBe(true);
    expect(MODELES_AUDITES.has('Session')).toBe(false);
  });

  it('renseigne createdBy et updatedBy à la création', async () => {
    const r = await executer(hook(7), 'Lieu', 'create', { data: { nom: 'A' } });
    expect(r.data).toEqual({ nom: 'A', createdBy: 7, updatedBy: 7 });
  });

  it('connecte l’acteur quand l’entrée utilise des relations (mode checked)', async () => {
    const r = await executer(hook(7), 'Enfant', 'create', {
      data: { familleAgent: { create: { id: 1 } } },
    });
    expect(r.data.createdByUser).toEqual({ connect: { id: 7 } });
    expect(r.data.updatedByUser).toEqual({ connect: { id: 7 } });
    expect(r.data.createdBy).toBeUndefined();
  });

  it('ne renseigne que updatedBy en modification', async () => {
    const r = await executer(hook(7), 'Lieu', 'update', {
      where: { id: 1 },
      data: { nom: 'B' },
    });
    expect(r.data).toEqual({ nom: 'B', updatedBy: 7 });
  });

  it('marque chaque ligne de createMany et les updateMany', async () => {
    const h = hook(7);
    const c = await executer(h, 'Lieu', 'createMany', {
      data: [{ nom: 'A' }, { nom: 'B' }],
    });
    expect(c.data.every((d: any) => d.createdBy === 7 && d.updatedBy === 7)).toBe(true);
    const u = await executer(h, 'Lieu', 'updateMany', { data: { nom: 'C' } });
    expect(u.data).toEqual({ nom: 'C', updatedBy: 7 });
  });

  it('marque les deux branches d’un upsert', async () => {
    const r = await executer(hook(7), 'Lieu', 'upsert', {
      create: { nom: 'A' },
      update: { nom: 'B' },
    });
    expect(r.create).toMatchObject({ createdBy: 7, updatedBy: 7 });
    expect(r.update).toEqual({ nom: 'B', updatedBy: 7 });
  });

  it('respecte une valeur explicite de l’appelant', async () => {
    const r = await executer(hook(7), 'Invitation', 'create', {
      data: { email: 'a@b.c', createdBy: 42 },
    });
    expect(r.data).toMatchObject({ createdBy: 42, updatedBy: 7 });
  });

  it('laisse la requête intacte sans acteur ou pour un modèle non audité', async () => {
    const sansActeur = await executer(hook(undefined), 'Lieu', 'create', { data: { nom: 'A' } });
    expect(sansActeur.data).toEqual({ nom: 'A' });
    const session = await executer(hook(7), 'Session', 'update', { data: { id: 'x' } });
    expect(session.data).toEqual({ id: 'x' });
  });
});

describe('AuditContextService', () => {
  const cls: ClsService = ClsServiceManager.getClsService();
  const audit = new AuditContextService(cls);

  it('lit l’acteur posé dans le contexte de la requête', async () => {
    await cls.run(async () => {
      audit.setActorId(12);
      await Promise.resolve();
      expect(audit.getActorId()).toBe(12);
      expect(audit.creation()).toEqual({ createdBy: 12, updatedBy: 12 });
      expect(audit.modification()).toEqual({ updatedBy: 12 });
    });
  });

  it('isole les requêtes concurrentes', async () => {
    const lire = (id: number) =>
      cls.run(async () => {
        audit.setActorId(id);
        await new Promise((r) => setTimeout(r, 5));
        return audit.getActorId();
      });
    expect(await Promise.all([lire(1), lire(2)])).toEqual([1, 2]);
  });

  it('ne renvoie aucun acteur hors contexte', () => {
    expect(audit.getActorId()).toBeUndefined();
    expect(audit.creation()).toEqual({});
  });
});
