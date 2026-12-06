import { describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  process.env.NODE_ENV = 'development';
});

import { UtilisateurController } from '../../src/modules/utilisateur/utilisateur.controller.js';

vi.mock('../../src/modules/utilisateur/utilisateur.service.js', () => ({
  UtilisateurService: class UtilisateurService {},
}));

describe('UtilisateurController', () => {
  it('transmet les filtres de liste au service', async () => {
    const lister = vi.fn().mockResolvedValue([]);
    const controller = new UtilisateurController(
      { lister } as never,
      {} as never,
    );

    await controller.lister({ role: 'ADJOINT,CHEF', actif: true });

    expect(lister).toHaveBeenCalledWith({
      role: 'ADJOINT,CHEF',
      actif: true,
    });
  });
});
