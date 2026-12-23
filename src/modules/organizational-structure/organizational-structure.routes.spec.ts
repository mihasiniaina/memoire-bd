import { Test } from '@nestjs/testing';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import request from 'supertest';
import { StructureOrganisationnelleController } from './organizational-structure.controller.js';
import { CreateAgenceUseCase } from './use-cases/agence.save.js';
import { UpdateAgenceUseCase } from './use-cases/agence.update.js';
import { ReadAllAgencesUseCase } from './use-cases/agence.read.js';
import { CreateDirectionUseCase } from './use-cases/direction.save.js';
import { UpdateDirectionUseCase } from './use-cases/direction.update.js';
import { ReadAllDirectionsUseCase } from './use-cases/direction.read.js';
import { CreateServiceUseCase } from './use-cases/service.save.js';
import { UpdateServiceUseCase } from './use-cases/service.update.js';
import { ReadServiceUseCase } from './use-cases/service.read.js';

/**
 * E15 : les routes déclaraient `:code-agence`, qu'Express lit comme le paramètre
 * `code` suivi du texte « -agence ». Les PATCH lisaient `code-agence` et
 * recevaient toujours `undefined`.
 */
describe('Routes des structures (E15)', () => {
  let app: INestApplication;
  const mocks = {
    updateAgence: { execute: vi.fn().mockResolvedValue(undefined) },
    readAgence: { findById: vi.fn().mockResolvedValue({ codeAgence: 'A-TSA' }), findAll: vi.fn() },
    updateDirection: { execute: vi.fn().mockResolvedValue(undefined) },
    readDirection: { findById: vi.fn().mockResolvedValue({}), findAll: vi.fn() },
    updateService: { updateNom: vi.fn().mockResolvedValue(undefined), updateCodeDirection: vi.fn().mockResolvedValue(undefined) },
    readService: { findById: vi.fn().mockResolvedValue({}), findAll: vi.fn(), findByDirection: vi.fn().mockResolvedValue([]) },
  };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [StructureOrganisationnelleController],
      providers: [
        { provide: CreateAgenceUseCase, useValue: {} },
        { provide: UpdateAgenceUseCase, useValue: mocks.updateAgence },
        { provide: ReadAllAgencesUseCase, useValue: mocks.readAgence },
        { provide: CreateDirectionUseCase, useValue: {} },
        { provide: UpdateDirectionUseCase, useValue: mocks.updateDirection },
        { provide: ReadAllDirectionsUseCase, useValue: mocks.readDirection },
        { provide: CreateServiceUseCase, useValue: {} },
        { provide: UpdateServiceUseCase, useValue: mocks.updateService },
        { provide: ReadServiceUseCase, useValue: mocks.readService },
      ],
    }).compile();
    app = module.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true }));
    await app.init();
  });

  afterAll(() => app?.close());

  it('GET /agencies/A-TSA lit le code complet', async () => {
    await request(app.getHttpServer()).get('/organizational-structures/agencies/A-TSA').expect(200);
    expect(mocks.readAgence.findById).toHaveBeenCalledWith('A-TSA');
  });

  it('PATCH /agencies/A-TSA transmet le code au cas d’usage', async () => {
    await request(app.getHttpServer())
      .patch('/organizational-structures/agencies/A-TSA')
      .send({ nomAgence: 'Toamasina' })
      .expect(204);
    expect(mocks.updateAgence.execute).toHaveBeenCalledWith(
      { codeAgence: 'A-TSA', nomAgence: 'Toamasina' },
      undefined,
    );
  });

  it('PATCH /directions/D-FIN transmet le code', async () => {
    await request(app.getHttpServer())
      .patch('/organizational-structures/directions/D-FIN')
      .send({ nomDirection: 'Finances' })
      .expect(204);
    expect(mocks.updateDirection.execute.mock.calls[0][0]).toMatchObject({ codeDirection: 'D-FIN' });
  });
});
