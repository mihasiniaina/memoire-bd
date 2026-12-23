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

describe('AttestationRepository.avecLibelles (P4)', () => {
  const agent = (matricule: number, extra: Record<string, unknown>) => ({
    matricule,
    statutPEC: 'AGENT',
    observationMatricule: null,
    agentType: 'AGENT_ACTIF',
    personne: { nom: `NOM${matricule}`, prenom: 'Prénom' },
    service: null,
    structureOrganisationnelle: null,
    ...extra,
  });

  it('calcule prestataire, lieu, agent et affectation en deux requêtes', async () => {
    const prestataire = { findMany: vi.fn().mockResolvedValue([{ id: 3, nom: 'Clinique', lieu: { nom: 'Toamasina' } }]) };
    const agentDelegate = {
      findMany: vi.fn().mockResolvedValue([
        agent(1, { agentType: 'AGENT_RETRAITE' }),
        agent(2, { service: { direction: { nom: 'Direction des finances' } } }),
        agent(3, { structureOrganisationnelle: { structureOrganisationnelleType: 'AGENCE' } }),
      ]),
    };
    const repo = new AttestationRepository({ prestataire, agent: agentDelegate } as never);
    const pec = (matricule: number) => ({ id: matricule, prestataireID: 3, beneficiary: { matricule } });

    const resultat = await (
      repo as unknown as { avecLibelles(l: unknown[]): Promise<{ libelles: Record<string, unknown> }[]> }
    ).avecLibelles([pec(1), pec(2), pec(3), pec(4)]);

    expect(prestataire.findMany).toHaveBeenCalledOnce();
    expect(agentDelegate.findMany).toHaveBeenCalledOnce();
    expect(resultat.map((r) => r.libelles.affectation)).toEqual([
      'Retraité',
      'Direction des finances',
      'Agence',
      null,
    ]);
    expect(resultat[0].libelles).toMatchObject({
      prestataire: 'Clinique',
      lieu: 'Toamasina',
      agent: { nom: 'NOM1', prenom: 'Prénom', statutPEC: 'AGENT' },
    });
    expect(resultat[3].libelles.agent).toBeNull();
  });
});
