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

describe('AttestationRepository.updateById : service du prestataire (ATT-2)', () => {
  const ecrit = async (champs: object) => {
    const update = vi.fn().mockRejectedValue(new Error('arrêt après capture'));
    await new AttestationRepository({ attestation: { update } } as never)
      .updateById(5, champs)
      .catch(() => undefined);
    return update.mock.calls[0][0].data;
  };

  it('absent, le service ne change pas ; null ou blanc, il est effacé', async () => {
    expect(await ecrit({ attestationPath: 'a.pdf' })).toEqual({ attestationPath: 'a.pdf' });
    expect(await ecrit({ servicePrestataire: null })).toEqual({ servicePrestataire: null });
    expect(await ecrit({ servicePrestataire: '  ' })).toEqual({ servicePrestataire: null });
    expect(await ecrit({ servicePrestataire: 'Radio' })).toEqual({ servicePrestataire: 'Radio' });
  });

  it('un autre champ à null reste ignoré', async () => {
    expect(await ecrit({ prestataireID: null, servicePrestataire: null })).toEqual({ servicePrestataire: null });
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

describe('AttestationRepository.transitionStatus', () => {
  const donneesEcrites = async (vers: 'VALIDEE' | 'REFUSEE') => {
    const updateMany = vi.fn().mockResolvedValue({ count: 0 });
    const repo = new AttestationRepository({ attestation: { updateMany } } as never);
    await repo.transitionStatus(5, 'EN_ATTENTE', vers, undefined, { motifRefusID: 3, explication: 'Détail' });
    return updateMany.mock.calls[0][0];
  };

  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-21T09:00:00Z') });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('fixe la validation et l’expiration à 30 jours, sans date de refus', async () => {
    expect(await donneesEcrites('VALIDEE')).toEqual({
      where: { id: 5, statut: 'EN_ATTENTE' },
      data: {
        statut: 'VALIDEE',
        dateValidation: new Date('2026-12-21T09:00:00Z'),
        dateExpiration: new Date('2027-01-20T00:00:00Z'),
      },
    });
  });

  it('date et motive le refus, détache le PDF, sans validation ni expiration', async () => {
    expect((await donneesEcrites('REFUSEE')).data).toEqual({
      statut: 'REFUSEE',
      dateValidation: null,
      dateRefus: new Date('2026-12-21T09:00:00Z'),
      motifRefusID: 3,
      explicationRefus: 'Détail',
      attestationPath: null,
    });
  });
});
