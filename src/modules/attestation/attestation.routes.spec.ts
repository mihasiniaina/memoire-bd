import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { AddressInfo } from 'node:net';
import { AttestationController } from './attestation.controller.js';
import { ReviewAttestationUseCase } from './use-cases/attestation.review.js';

/** ATT-1 : une décision exige la version de la fiche consultée. */
describe('Routes de décision des attestations (ATT-1)', () => {
  let app: INestApplication;
  let base: string;
  const decision = { approve: vi.fn(), reject: vi.fn() };
  const VERSION = '2026-12-27T08:00:00.123Z';

  beforeAll(async () => {
    const module = await Test.createTestingModule({ controllers: [AttestationController] })
      .useMocker((jeton) => (jeton === ReviewAttestationUseCase ? decision : {}))
      .compile();
    app = module.createNestApplication({ logger: false });
    app.useGlobalPipes(new ValidationPipe({ transform: true }));
    await app.listen(0, '127.0.0.1');
    base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  }, 60_000);

  beforeEach(() => {
    decision.approve.mockReset().mockRejectedValue(new Error('arrêt après capture'));
    decision.reject.mockReset().mockRejectedValue(new Error('arrêt après capture'));
  });

  afterAll(() => app?.close());

  const envoyer = async (route: string, ifMatch?: string) =>
    (
      await fetch(`${base}/attestations/5/${route}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', ...(ifMatch && { 'if-match': ifMatch }) },
        body: JSON.stringify(route === 'rejection' ? { motif: 'Pièce manquante' } : {}),
      })
    ).status;

  it.each(['approval', 'rejection'])('%s : 428 sans version, 400 si elle est illisible', async (route) => {
    expect(await envoyer(route)).toBe(428);
    expect(await envoyer(route, '*')).toBe(428);
    expect(await envoyer(route, 'hier')).toBe(400);
    expect(decision.approve).not.toHaveBeenCalled();
    expect(decision.reject).not.toHaveBeenCalled();
  });

  it('transmet la version au cas d’usage', async () => {
    await envoyer('approval', VERSION);
    expect(decision.approve).toHaveBeenCalledWith(5, new Date(VERSION));
    await envoyer('rejection', `"${VERSION}"`);
    expect(decision.reject.mock.calls[0].slice(0, 2)).toEqual([5, 'Pièce manquante']);
    expect(decision.reject.mock.calls[0][3]).toEqual(new Date(VERSION));
  });
});
