import type { MessageEvent } from '@nestjs/common';
import type { PrismaService } from '../../infrastructure/prisma/prisma.service.js';
import type { MessageNotification } from '../notification/notification-relais.service.js';
import { DiffuseurService } from './diffuseur.service.js';
import {
  FluxNotificationsService,
  INTERVALLE_PING_MS,
  INTERVALLE_VERIFICATION_SESSION_MS,
} from './flux-notifications.service.js';

vi.hoisted(() => {
  process.env.NODE_ENV = 'development';
});

function message(id: number, destinataires: number[] = [7]): MessageNotification {
  return {
    id: String(id),
    type: 'AGENT_CREE',
    action: 'CREATION',
    niveau: 'INFORMATION',
    categorie: 'PERMISSION',
    ressourceType: 'agent',
    ressourceId: '1',
    cliquable: true,
    titre: 't',
    message: 'm',
    payload: {},
    acteurId: 1,
    creeeLe: '2026-12-16T10:00:00.000Z',
    destinataires,
  };
}

function ligne(id: number) {
  const { destinataires, creeeLe, ...reste } = message(id);
  return {
    ...reste,
    id: BigInt(id),
    creeeLe: new Date(creeeLe),
    destinataires: destinataires.map((utilisateurId) => ({ utilisateurId })),
  };
}

function prismaFactice(opts: { manquees?: number[]; session?: object | null } = {}) {
  let liberer!: () => void;
  const rattrapageBloque = new Promise<void>((r) => (liberer = r));
  return {
    liberer,
    prisma: {
      notification: {
        findMany: vi.fn(async () => {
          await rattrapageBloque;
          return (opts.manquees ?? []).map(ligne);
        }),
      },
      session: {
        findUnique: vi.fn(async () =>
          opts.session === undefined
            ? { revoqueeLe: null, expirationAbsolue: new Date(Date.now() + 1e9), inactiviteExpireLe: new Date(Date.now() + 1e9) }
            : opts.session,
        ),
      },
    } as unknown as PrismaService,
  };
}

const vider = () => new Promise((r) => setImmediate(r));

describe('DiffuseurService', () => {
  it('pousse seulement aux flux des destinataires, sans la liste des destinataires', () => {
    const d = new DiffuseurService();
    const recus7: unknown[] = [];
    const recus8: unknown[] = [];
    d.abonner(7).subscribe((n) => recus7.push(n));
    d.abonner(8).subscribe((n) => recus8.push(n));

    expect(d.pousser(message(1, [7]))).toBe(1);
    expect(recus7).toHaveLength(1);
    expect(recus7[0]).not.toHaveProperty('destinataires');
    expect(recus8).toHaveLength(0);
  });

  it('libère le registre à la déconnexion du dernier onglet', () => {
    const d = new DiffuseurService();
    const a = d.abonner(7);
    const b = d.abonner(7);
    expect(d.connexions).toBe(2);
    d.desabonner(7, a);
    d.desabonner(7, b);
    expect(d.connexions).toBe(0);
  });
});

describe('FluxNotificationsService', () => {
  it('rattrape depuis Last-Event-ID, puis passe au direct sans doublon ni perte', async () => {
    const diffuseur = new DiffuseurService();
    const f = prismaFactice({ manquees: [11, 12] });
    const service = new FluxNotificationsService(f.prisma, diffuseur);
    const recus: MessageEvent[] = [];
    const sub = service.ouvrir({ utilisateurId: 7, sessionId: 's', dernierId: '10' }).subscribe((e) => recus.push(e));

    // Pendant le rattrapage : un doublon (12) et une nouvelle (13) arrivent.
    diffuseur.pousser(message(12));
    diffuseur.pousser(message(13));
    expect(recus).toHaveLength(0);

    f.liberer();
    await vider();
    diffuseur.pousser(message(13));
    diffuseur.pousser(message(14));

    expect(recus.map((e) => e.id)).toEqual(['11', '12', '13', '14']);
    expect(recus.every((e) => e.type === 'notification')).toBe(true);
    sub.unsubscribe();
    expect(diffuseur.connexions).toBe(0);
  });

  it('ignore un Last-Event-ID invalide', async () => {
    const f = prismaFactice({ manquees: [1] });
    f.liberer();
    new FluxNotificationsService(f.prisma, new DiffuseurService())
      .ouvrir({ utilisateurId: 7, sessionId: 's', dernierId: '1; DROP' })
      .subscribe()
      .unsubscribe();
    await vider();
    expect(f.prisma.notification.findMany).not.toHaveBeenCalled();
  });

  describe('avec minuteurs', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('envoie un ping périodique', () => {
      const f = prismaFactice();
      const recus: MessageEvent[] = [];
      const sub = new FluxNotificationsService(f.prisma, new DiffuseurService())
        .ouvrir({ utilisateurId: 7, sessionId: 's' })
        .subscribe((e) => recus.push(e));
      vi.advanceTimersByTime(INTERVALLE_PING_MS);
      expect(recus.at(-1)?.type).toBe('ping');
      sub.unsubscribe();
    });

    it('ferme le flux quand la session est révoquée', async () => {
      const f = prismaFactice({ session: null });
      const diffuseur = new DiffuseurService();
      let termine = false;
      new FluxNotificationsService(f.prisma, diffuseur)
        .ouvrir({ utilisateurId: 7, sessionId: 's' })
        .subscribe({ complete: () => (termine = true) });
      await vi.advanceTimersByTimeAsync(INTERVALLE_VERIFICATION_SESSION_MS);
      expect(termine).toBe(true);
      expect(diffuseur.connexions).toBe(0);
    });
  });
});
