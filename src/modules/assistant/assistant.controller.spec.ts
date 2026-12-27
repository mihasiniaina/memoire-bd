import { BadRequestException, ConflictException, ValidationPipe, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { AddressInfo } from 'node:net';
import { AssistantController } from './assistant.controller.js';
import { ErreurAssistant } from './domain/erreurs.js';
import { ActionsService } from './services/actions.service.js';
import { ConversationService, type Evenement } from './services/conversation.service.js';
import { ElementsService } from './services/elements.service.js';

describe('Flux HTTP', () => {
  const id = '22222222-2222-4222-8222-222222222222';
  let repondre: (e: (x: Evenement) => void, s: AbortSignal) => Promise<void>;
  let ouvrir: (question: string) => Promise<string>;
  let completer: (outil: string) => Promise<{ id: string; lecture: never }>;
  let url: string;
  let app: INestApplication;
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [AssistantController],
      providers: [
        { provide: ActionsService, useValue: { confirmer: async (action: string, _u: unknown, fichier?: { buffer: Buffer }) => ({ id: action, titre: fichier?.buffer.toString() ?? 'sans fichier' }) } },
        { provide: ElementsService, useValue: {} },
        { provide: ConversationService, useValue: { controler: async (_u: unknown, outil: string, valeurs: object) => ({ erreurs: { outil, ...valeurs } }), completer: (_u: unknown, _i: string, outil: string) => completer(outil), ouvrir: (_u: unknown, question: string) => ouvrir(question), modifier: async (_u: unknown, _i: string, changement: unknown) => changement, repondre: (_u: unknown, _i: string, e: never, s: never) => repondre(e, s) } },
      ],
    }).compile();
    app = module.createNestApplication({ logger: false });
    app.use((req: { auth?: unknown }, _res: unknown, next: () => void) => { req.auth = { utilisateur: { id: 7 } }; next(); });
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true }));
    await app.listen(0);
    url = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}/assistant/messages`;
  });
  beforeEach(() => { ouvrir = async () => id; });
  afterAll(() => app?.close());
  const poser = (corps: unknown, signal?: AbortSignal) =>
    fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps), signal });

  it('envoie les événements puis « fin »', async () => {
    repondre = async (e) => e({ type: 'texte', texte: 'Été' });
    const r = await poser({ question: 'x' });
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toContain('text/event-stream');
    expect(await r.text()).toBe(`data: {"type":"conversation","id":"${id}"}\n\ndata: {"type":"texte","texte":"Été"}\n\ndata: {"type":"fin"}\n\n`);
  });
  it('annonce une panne du modèle et refuse une question vide en JSON', async () => {
    repondre = async () => { throw new ErreurAssistant('LIMITE_JOUR'); };
    expect(await (await poser({ question: 'x' })).text()).toContain('"code":"LIMITE_JOUR","titre":"Limite du jour atteinte"');
    repondre = async () => { throw new Error('mot de passe de la base'); };
    const inattendue = await (await poser({ question: 'x' })).text();
    expect(inattendue).toContain('INTERNE');
    expect(inattendue).not.toContain('mot de passe');
    for (const question of ['', '   ', 'x'.repeat(2001)]) expect((await poser({ question })).status).toBe(400);
  });
  it('répond en JSON, pas en flux, quand la conversation est occupée', async () => {
    ouvrir = async () => { throw new ConflictException('L’assistant répond déjà.'); };
    const r = await poser({ question: 'x' });
    expect([r.status, await r.json()]).toEqual([409, expect.objectContaining({ message: 'L’assistant répond déjà.' })]);
  });
  it('complète une demande dans le même flux, ou renvoie un message par champ', async () => {
    const envoyer = (corps: unknown) =>
      fetch(url.replace('messages', 'complements'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) });
    const corps = { conversationId: id, outil: 'resumer_journal', valeurs: { du: '2026-12' } };
    completer = async (outil) => ({ id, lecture: outil as never });
    repondre = async (e) => e({ type: 'texte', texte: 'Lu' });
    expect(await (await envoyer(corps)).text()).toContain('"texte":"Lu"}\n\ndata: {"type":"fin"}');
    completer = async () => { throw new BadRequestException({ statusCode: 400, message: 'x', champs: { periode: 'Choisissez une période.' } }); };
    const refus = await envoyer(corps);
    expect([refus.status, (await refus.json()).champs]).toEqual([400, { periode: 'Choisissez une période.' }]);
    for (const faux of [{ ...corps, conversationId: 'x' }, { ...corps, valeurs: 'x' }, { ...corps, outil: undefined }]) expect((await envoyer(faux)).status).toBe(400);
  });
  it('contrôle un groupe de champs, listes comprises, sans rien créer', async () => {
    const controler = (corps: unknown) =>
      fetch(url.replace('messages', 'complements/controle'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) });
    const r = await controler({ outil: 'creer_prestataire', valeurs: { prestations: ['A', 'B'] } });
    expect([r.status, await r.json()]).toEqual([200, { erreurs: { outil: 'creer_prestataire', prestations: ['A', 'B'] } }]);
    expect((await controler({ outil: 'x', valeurs: 'x' })).status).toBe(400);
  });
  it('confirme avec ou sans fichier, et refuse un fichier trop lourd', async () => {
    const confirmer = (taille?: number) => {
      const body = new FormData();
      if (taille) body.append('fichier', new Blob(['%PDF-'.padEnd(taille, ' ')]), 'c.pdf');
      return fetch(url.replace('messages', `actions/${id}/confirmation`), { method: 'POST', ...(taille && { body }) });
    };
    expect(await (await confirmer()).json()).toEqual({ id, titre: 'sans fichier' });
    expect(await (await confirmer(5)).json()).toEqual({ id, titre: '%PDF-' });
    expect((await confirmer(10 * 1024 * 1024 + 1)).status).toBe(413);
  });
  it('n’appelle pas le modèle si la page se ferme pendant l’enregistrement', async () => {
    const page = new AbortController();
    const vu = new Promise<boolean>((ok) => {
      ouvrir = async () => { page.abort(); await new Promise((suite) => setTimeout(suite, 200)); return id; };
      repondre = async (_e, signal) => ok(signal.aborted);
    });
    await expect(poser({ question: 'x' }, page.signal)).rejects.toThrow();
    expect(await vu).toBe(true);
  });
  it('nettoie le nom d’une conversation et refuse un nom vide ou trop long', async () => {
    const renommer = (corps: unknown) =>
      fetch(url.replace('messages', `conversations/${id}`), { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) });
    expect(await (await renommer({ titre: '  Clinique ' })).json()).toEqual({ titre: 'Clinique' });
    expect(await (await renommer({ epinglee: true })).json()).toEqual({ epinglee: true });
    for (const corps of [{ titre: '  ' }, { titre: null }, { titre: 'x'.repeat(121) }, { epinglee: 'oui' }]) {
      expect((await renommer(corps)).status).toBe(400);
    }
  });
  it('interrompt le modèle quand le navigateur ferme la connexion', async () => {
    const interrompu = new Promise<void>((ok) => { repondre = (_e, s) => new Promise((_, ko) => s.addEventListener('abort', () => { ok(); ko(new Error('abort')); })); });
    const c = new AbortController();
    const r = await poser({ question: 'x' }, c.signal);
    expect(r.status).toBe(200); c.abort();
    await interrompu;
  });
});
