import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '../../../src/generated/prisma/client.js';
import {
  DeletionValidationRequiredError,
  HardDeleteForbiddenError,
} from '../../../src/common/errors/soft-delete.errors.js';
import { createSoftDeleteExtension } from '../../../src/infrastructure/prisma/extension/soft-delete.extension.js';

describe('createSoftDeleteExtension', () => {
  it('refuses any write of the deletion status outside the engine', async () => {
    const base = {
      $extends: vi.fn((extension) => extension),
    } as unknown as PrismaClient;

    const extension = createSoftDeleteExtension(base, {
      models: ['Agent'],
      operations: ['create', 'update'],
      parents: {},
    }) as any;
    const query = vi.fn().mockResolvedValue({ count: 0 });

    for (const suppressionStatut of ['EN_ATTENTE', null, { set: 'REJETE' }]) {
      await expect(
        extension.query.$allModels.$allOperations({
          model: 'Agent',
          operation: 'updateMany',
          args: { where: { matricule: 1 }, data: { suppressionStatut } },
          query,
        }),
      ).rejects.toBeInstanceOf(DeletionValidationRequiredError);
    }
    expect(query).not.toHaveBeenCalled();
  });

  it('blocks hard deletes through $allOperations (runtime path)', async () => {
    const base = {
      $extends: vi.fn((extension) => extension),
    } as unknown as PrismaClient;

    const extension = createSoftDeleteExtension(base, {
      models: ['Agent'],
      operations: [],
    }) as any;
    const query = vi.fn().mockResolvedValue({ count: 0 });

    await expect(
      extension.query.$allModels.$allOperations({
        model: 'Agent',
        operation: 'delete',
        args: { where: { id: 1 } },
        query,
      }),
    ).rejects.toBeInstanceOf(HardDeleteForbiddenError);
    await expect(
      extension.query.$allModels.$allOperations({
        model: 'Agent',
        operation: 'deleteMany',
        args: { where: { id: 1 } },
        query,
      }),
    ).rejects.toBeInstanceOf(HardDeleteForbiddenError);
    expect(query).not.toHaveBeenCalled();
  });

  it('forwards hard deletes for unmanaged models', async () => {
    const base = {
      $extends: vi.fn((extension) => extension),
    } as unknown as PrismaClient;

    const extension = createSoftDeleteExtension(base, {
      models: ['Agent'],
      operations: [],
    }) as any;
    const query = vi.fn().mockResolvedValue({ count: 1 });

    await expect(
      extension.query.$allModels.$allOperations({
        model: 'Prestataire',
        operation: 'delete',
        args: { where: { id: 1 } },
        query,
      }),
    ).resolves.toEqual({ count: 1 });
    expect(query).toHaveBeenCalledWith({ where: { id: 1 } });
  });
});
