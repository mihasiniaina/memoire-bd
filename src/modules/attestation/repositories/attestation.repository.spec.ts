import { AttestationRepository } from './attestation.repository.js';

/**
 * Le bénéficiaire d'une PEC était ignoré à la modification : le type d'entrée
 * s'écrivait `idpBenificiaire` et le dépôt envoyait `idpBeneficiary` à Prisma.
 */
describe('AttestationRepository.updateById', () => {
  it('transmet le bénéficiaire et le prestataire à Prisma', async () => {
    const update = vi.fn().mockRejectedValue(new Error('arrêt après capture'));
    const repo = new AttestationRepository({ attestation: { update } } as never);

    await repo
      .updateById(5, { idpBeneficiaire: '100090CJT01', prestataireID: 3 })
      .catch(() => undefined);

    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 5 },
        data: { idpBeneficiaire: '100090CJT01', prestataireID: 3 },
      }),
    );
  });
});
