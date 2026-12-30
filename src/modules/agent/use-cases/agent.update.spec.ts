import { BadRequestException } from '@nestjs/common';
import { UpdateAgentUseCase } from './agent.update.js';

/** AGE-1 : la mise à la retraite passe par sa propre action, pas par la modification. */
function creer(agentType: 'AGENT_ACTIF' | 'AGENT_RETRAITE') {
  const agents = {
    findByMatricule: vi.fn().mockResolvedValue({ id: 7, agentType }),
    updatePartial: vi.fn(),
  };
  const personnes = { update: vi.fn(), findById: vi.fn().mockResolvedValue({ nom: 'RAKOTO', prenom: 'Fano' }) };
  const prisma = { $transaction: (fn: (t: unknown) => unknown) => fn({}) };
  const notifications = { enregistrer: vi.fn(), publier: vi.fn() };
  const useCase = new UpdateAgentUseCase(
    prisma as never, personnes as never, agents as never, {} as never, notifications as never,
  );
  return { useCase, agents, notifications };
}

describe('UpdateAgentUseCase (AGE-1)', () => {
  it('refuse de passer un agent actif à la retraite, en nommant la bonne action', async () => {
    const { useCase, agents, notifications } = creer('AGENT_ACTIF');
    const essai = useCase.updatePartial({ matricule: 100090, backOfficeFrontOffice: 'RETRAITE' });
    await expect(essai).rejects.toBeInstanceOf(BadRequestException);
    await expect(essai).rejects.toThrow('Mettre à la retraite');
    expect(agents.updatePartial).not.toHaveBeenCalled();
    expect(notifications.enregistrer).not.toHaveBeenCalled();
  });

  it('modifie un agent déjà retraité', async () => {
    const { useCase, agents } = creer('AGENT_RETRAITE');
    await useCase.updatePartial({ matricule: 100090, backOfficeFrontOffice: 'RETRAITE', nom: 'RABE' });
    expect(agents.updatePartial).toHaveBeenCalledOnce();
  });
});
