import type { EventPublisher } from '../../infrastructure/messaging/event-publisher.js';
import type { PrismaService } from '../../infrastructure/prisma/prisma.service.js';
import { NotificationRelaisService, TAILLE_LOT } from './notification-relais.service.js';

vi.hoisted(() => {
  process.env.NODE_ENV = 'development';
});

function ligne(id: number) {
  return {
    id: BigInt(id),
    type: 'AGENT_CREE',
    action: 'CREATION',
    categorie: 'PERMISSION',
    ressourceType: 'agent',
    ressourceId: String(id),
    cliquable: true,
    titre: 't',
    message: 'm',
    payload: {},
    acteurId: 1,
    creeeLe: new Date('2026-12-16T10:00:00Z'),
    destinataires: [{ utilisateurId: 7 }],
  };
}

/** Outbox en mémoire derrière un faux client Prisma. */
function outbox(ids: number[]) {
  const enAttente = new Set(ids);
  const tentatives = new Map<number, number>();
  const tx = {
    $queryRaw: vi.fn(async () =>
      [...enAttente].sort((a, b) => a - b).slice(0, TAILLE_LOT).map((id) => ({ id: BigInt(id) })),
    ),
    notification: {
      findMany: vi.fn(async ({ where }: { where: { id: { in: bigint[] } } }) =>
        where.id.in.map((id) => ligne(Number(id))),
      ),
      updateMany: vi.fn(async ({ where }: { where: { id: { in: bigint[] } } }) => {
        for (const id of where.id.in) enAttente.delete(Number(id));
      }),
      update: vi.fn(async ({ where }: { where: { id: bigint } }) => {
        const id = Number(where.id);
        tentatives.set(id, (tentatives.get(id) ?? 0) + 1);
      }),
    },
  };
  const prisma = { $transaction: vi.fn((fn: (t: typeof tx) => unknown) => fn(tx)) };
  return { prisma: prisma as unknown as PrismaService, enAttente, tentatives };
}

function publisher(echecApres = Infinity) {
  const publies: { message: { id: string; destinataires: number[] }; messageId: string }[] = [];
  return {
    publies,
    port: {
      publier: vi.fn(async (_e: string, message: never, { messageId }: { messageId: string }) => {
        if (publies.length >= echecApres) throw new Error('broker absent');
        publies.push({ message, messageId });
      }),
    } as unknown as EventPublisher,
  };
}

describe('NotificationRelaisService', () => {
  it('publie les notifications en attente puis les marque publiées', async () => {
    const o = outbox([1, 2, 3]);
    const p = publisher();
    await new NotificationRelaisService(o.prisma, p.port).relayer();

    expect(p.publies.map((x) => x.messageId)).toEqual(['1', '2', '3']);
    expect(p.publies[0].message).toMatchObject({ id: '1', destinataires: [7] });
    expect(o.enAttente.size).toBe(0);
  });

  it('vide l’outbox par lots successifs', async () => {
    const ids = Array.from({ length: TAILLE_LOT + 5 }, (_, i) => i + 1);
    const o = outbox(ids);
    const p = publisher();
    await new NotificationRelaisService(o.prisma, p.port).relayer();
    expect(p.publies).toHaveLength(ids.length);
    expect(o.enAttente.size).toBe(0);
  });

  it('s’arrête au premier échec, garde le reste en attente et compte la tentative', async () => {
    const o = outbox([1, 2, 3]);
    const p = publisher(1);
    await new NotificationRelaisService(o.prisma, p.port).relayer();

    expect(p.publies.map((x) => x.messageId)).toEqual(['1']);
    expect([...o.enAttente]).toEqual([2, 3]);
    expect(o.tentatives.get(2)).toBe(1);
  });

  it('ne lance pas deux tours en parallèle', async () => {
    const o = outbox([1]);
    const p = publisher();
    const relais = new NotificationRelaisService(o.prisma, p.port);
    await Promise.all([relais.relayer(), relais.relayer(), relais.relayer()]);
    expect(p.publies).toHaveLength(1);
  });
});
