import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { ModeleLangage } from './modele.port.js';

vi.hoisted(() => { process.env.GEMINI_API_KEY = 'factice'; });

describe('Adaptateur Gemini', () => {
  let recues: { input: { type: string }[] }[] = []; let enTetes: http.IncomingHttpHeaders = {};
  let repondre: (res: http.ServerResponse) => void;
  let faux: http.Server; let modele: ModeleLangage;
  const ev = (d: object) => `data: ${JSON.stringify(d)}\n\n`;
  const flux = (...evs: object[]) => (res: http.ServerResponse) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream' }); res.end(evs.map(ev).join(''));
  };
  const erreur = (statut: number, code: string) => (res: http.ServerResponse) => {
    res.writeHead(statut, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: { code, message: 'secret technique' } }));
  };
  const fin = (status: string) => ({ event_type: 'interaction.completed', interaction: { id: 'i', status, usage: { total_input_tokens: 100, total_output_tokens: 20, total_thought_tokens: 5 } } });
  const poser = (surTexte: (t: string) => void = () => undefined) =>
    modele.generer({
      consigne: 'c', outils: [{ nom: 'resumer_journal', description: 'd', parametres: { type: 'object' } }],
      messages: [{ auteur: 'utilisateur', texte: 'q1' }, { auteur: 'assistant', texte: 'r1' }, { auteur: 'utilisateur', texte: 'q2' }],
      etapes: [{ brut: [{ type: 'thought', signature: 's0' }, { type: 'function_call', id: 't0', name: 'resumer_journal', arguments: {} }], resultats: [{ appel: { id: 't0', nom: 'resumer_journal', arguments: {} }, contenu: 'r', erreur: false }] }],
    }, surTexte, new AbortController().signal);

  beforeAll(async () => {
    faux = http.createServer(async (req, res) => {
      let c = ''; for await (const m of req) c += m;
      recues.push(JSON.parse(c)); enTetes = req.headers; repondre(res);
    });
    await new Promise<void>((ok) => faux.listen(0, ok));
    process.env.GOOGLE_GEMINI_BASE_URL = `http://127.0.0.1:${(faux.address() as AddressInfo).port}`;
    const { GeminiAdapter } = await import('./gemini.adapter.js');
    modele = new GeminiAdapter();
  });
  beforeEach(() => { recues = []; });
  afterAll(() => { faux.closeAllConnections(); faux.close(); });

  it('dit que l’assistant est mal configuré quand la clé manque', async () => {
    vi.resetModules();
    process.env.GEMINI_API_KEY = '';
    const { GeminiAdapter } = await import('./gemini.adapter.js');
    process.env.GEMINI_API_KEY = 'factice';
    const sansCle = new GeminiAdapter();
    await expect(sansCle.generer({ consigne: 'c', outils: [], messages: [], etapes: [] }, () => undefined, new AbortController().signal)).rejects.toMatchObject({ code: 'CONFIGURATION' });
    expect(recues).toHaveLength(0);
  });

  it('envoie une requête conforme et relit le flux', async () => {
    repondre = flux(
      { event_type: 'step.start', index: 0, step: { type: 'thought' } },
      { event_type: 'step.delta', index: 0, delta: { type: 'thought_signature', signature: 's1' } }, { event_type: 'step.stop', index: 0 },
      { event_type: 'step.start', index: 1, step: { type: 'model_output' } },
      { event_type: 'step.delta', index: 1, delta: { type: 'text', text: 'Je ' } }, { event_type: 'step.delta', index: 1, delta: { type: 'text', text: 'cherche.' } },
      { event_type: 'step.start', index: 2, step: { type: 'function_call', id: 't1', name: 'resumer_journal', arguments: {} } },
      { event_type: 'step.delta', index: 2, delta: { type: 'arguments_delta', arguments: '{"du":"2026-11",' } }, { event_type: 'step.delta', index: 2, delta: { type: 'arguments_delta', arguments: '"au":"2026-11"}' } },
      fin('requires_action'));
    const morceaux: string[] = [];
    const r = await poser((t) => morceaux.push(t));
    expect(morceaux).toEqual(['Je ', 'cherche.']);
    const arguments_ = { du: '2026-11', au: '2026-11' };
    expect(r).toEqual({
      brut: [{ type: 'thought', signature: 's1' }, { type: 'model_output', content: [{ type: 'text', text: 'Je cherche.' }] }, { type: 'function_call', id: 't1', name: 'resumer_journal', arguments: arguments_ }],
      appels: [{ id: 't1', nom: 'resumer_journal', arguments: arguments_ }], jetonsEntree: 100, jetonsSortie: 25,
    });
    expect(recues[0]).toMatchObject({ model: 'gemini-3.5-flash-lite', stream: true, store: false, system_instruction: 'c', tools: [{ type: 'function', name: 'resumer_journal' }] });
    expect(recues[0].input.map(({ type }) => type)).toEqual(['user_input', 'model_output', 'user_input', 'thought', 'function_call', 'function_result']);
    expect(recues[0].input[3]).toEqual({ type: 'thought', signature: 's0' });
    expect(recues[0].input[5]).toEqual({ type: 'function_result', call_id: 't0', name: 'resumer_journal', result: 'r', is_error: false });
    expect(enTetes['x-goog-api-key']).toBe('factice');
  });

  it.each([
    [429, 'rate_limit_exceeded', 'LIMITE_MINUTE', 1], [429, 'quota_exceeded', 'LIMITE_JOUR', 1],
    [401, 'authentication', 'CONFIGURATION', 1], [404, 'model_not_found', 'CONFIGURATION', 1],
    [400, 'safety', 'BLOQUEE', 1], [400, 'invalid_request', 'REPONSE_INVALIDE', 1], [503, 'service_unavailable', 'INDISPONIBLE', 2],
  ])('traduit %i %s en %s', async (statut, code, attendu, appels) => {
    repondre = erreur(statut, code);
    await expect(poser()).rejects.toMatchObject({ code: attendu });
    expect(recues).toHaveLength(appels);
  });

  it('distingue la limite du jour de celle de la minute, avec le même code', async () => {
    const refuser = (message: string) => (res: http.ServerResponse) => {
      res.writeHead(429, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: { code: 'too_many_requests', message } }));
    };
    repondre = refuser('Rate limit exceeded for model x (limit: 500 requests per day on Free Tier). Please retry in 22h20m55s.');
    await expect(poser()).rejects.toMatchObject({ code: 'LIMITE_JOUR' });
    repondre = refuser('Rate limit exceeded for model x (limit: 15 requests per minute on Free Tier).');
    await expect(poser()).rejects.toMatchObject({ code: 'LIMITE_MINUTE' });
  });

  it('traduit une erreur en cours de flux et une réponse coupée', async () => {
    repondre = flux({ event_type: 'error', error: { code: 'quota_exceeded', message: 'x' } });
    await expect(poser()).rejects.toMatchObject({ code: 'LIMITE_JOUR' });
    repondre = flux({ event_type: 'step.start', index: 0, step: { type: 'function_call', id: 't', name: 'x', arguments: {} } }, fin('incomplete'));
    expect(await poser()).toMatchObject({ probleme: 'REPONSE_COUPEE', appels: [] });
  });

  it('ne retente pas un service saturé, qui a déjà fait attendre', async () => {
    repondre = erreur(503, 'service_unavailable');
    let heure = 0;
    const horloge = vi.spyOn(Date, 'now').mockImplementation(() => (heure += 60_000));
    try {
      await expect(poser()).rejects.toMatchObject({ code: 'INDISPONIBLE' });
    } finally {
      horloge.mockRestore();
    }
    expect(recues).toHaveLength(1);
  });

  it('ne retente pas une panne survenue après le début du texte', async () => {
    repondre = (res) => {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write(ev({ event_type: 'step.start', index: 0, step: { type: 'model_output', content: [{ type: 'text', text: 'Début' }] } }));
      setTimeout(() => res.destroy(), 50);
    };
    const morceaux: string[] = [];
    await expect(poser((t) => morceaux.push(t))).rejects.toMatchObject({ code: 'INDISPONIBLE' });
    expect([morceaux, recues.length]).toEqual([['Début'], 1]);
  });
});
