import { ConflictException } from '@nestjs/common';
import { RetireAgentUseCase } from './agent.retire.js';

/** A6 : une seconde mise à la retraite est refusée au lieu de passer en silence. */
function creer(dejaRetraite: boolean) {
  const tx = { personne: { findUnique: vi.fn().mockResolvedValue({ nom: 'RAKOTO', prenom: 'Fano' }) } };
  const prisma = { $transaction: (fn: (t: unknown) => unknown) => fn(tx) };
  const repo = {
    findByMatricule: vi.fn().mockResolvedValue({ id: 7 }),
    retireAgent: vi.fn().mockResolvedValue(!dejaRetraite),
  };
  const notifications = { enregistrer: vi.fn(), publier: vi.fn() };
  const useCase = new RetireAgentUseCase(prisma as never, repo as never, notifications as never);
  return { useCase, notifications };
}

describe('RetireAgentUseCase (A6)', () => {
  it('met à la retraite un agent actif et notifie', async () => {
    const { useCase, notifications } = creer(false);
    await useCase.retireAgent(100090);
    expect(notifications.enregistrer).toHaveBeenCalledOnce();
  });

  it('refuse un agent déjà retraité (409), sans notification', async () => {
    const { useCase, notifications } = creer(true);
    await expect(useCase.retireAgent(100090)).rejects.toBeInstanceOf(ConflictException);
    expect(notifications.enregistrer).not.toHaveBeenCalled();
    expect(notifications.publier).not.toHaveBeenCalled();
  });
});
