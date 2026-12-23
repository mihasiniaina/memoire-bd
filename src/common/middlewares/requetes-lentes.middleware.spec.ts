import { EventEmitter } from 'node:events';
import { Logger } from '@nestjs/common';
import { journaliserRequetesLentes } from './requetes-lentes.middleware.js';

function executer(seuil: number, dureeMs: number) {
  const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  const maintenant = vi.spyOn(performance, 'now').mockReturnValueOnce(0).mockReturnValueOnce(dureeMs);
  const reponse = Object.assign(new EventEmitter(), { statusCode: 200 });
  const suivant = vi.fn();
  journaliserRequetesLentes(seuil)(
    { method: 'GET', baseUrl: '', path: '/agents/7', route: { path: '/agents/:matricule' } } as never,
    reponse as never,
    suivant,
  );
  reponse.emit('finish');
  const appels = warn.mock.calls.map((c) => String(c[0]));
  warn.mockRestore();
  maintenant.mockRestore();
  return { appels, suivant };
}

describe('journaliserRequetesLentes (D12, PR3)', () => {
  it('signale une requête au-delà du seuil, avec la route déclarée', () => {
    const { appels, suivant } = executer(500, 620);
    expect(suivant).toHaveBeenCalledOnce();
    expect(appels).toEqual(['GET /agents/:matricule → 200 en 620 ms']);
  });

  it('ignore une requête rapide', () => {
    expect(executer(500, 40).appels).toEqual([]);
  });
});
