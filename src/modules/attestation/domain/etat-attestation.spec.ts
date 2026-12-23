import {
  etatAttestation,
  TransitionAttestationInterditeError,
} from './etat-attestation.js';

describe('EtatAttestation', () => {
  it('EN_ATTENTE peut être validée ou refusée', () => {
    expect(etatAttestation('EN_ATTENTE').valider()).toBe('VALIDEE');
    expect(etatAttestation('EN_ATTENTE').refuser()).toBe('REFUSEE');
  });

  it.each(['VALIDEE', 'REFUSEE'] as const)('%s est un état final', (statut) => {
    const etat = etatAttestation(statut);
    expect(() => etat.valider()).toThrow(TransitionAttestationInterditeError);
    expect(() => etat.refuser()).toThrow(TransitionAttestationInterditeError);
    expect(() => etat.verifierModifiable()).toThrow(TransitionAttestationInterditeError);
  });

  it('EN_ATTENTE reste modifiable', () => {
    expect(() => etatAttestation('EN_ATTENTE').verifierModifiable()).not.toThrow();
  });

  it('seule une PEC validée peut être utilisée', () => {
    expect(() => etatAttestation('VALIDEE').verifierUtilisable()).not.toThrow();
    for (const statut of ['EN_ATTENTE', 'REFUSEE'] as const) {
      expect(() => etatAttestation(statut).verifierUtilisable()).toThrow(
        TransitionAttestationInterditeError,
      );
    }
  });

  it('le refus d’une PEC validée renvoie un 409 lisible', () => {
    try {
      etatAttestation('VALIDEE').refuser();
    } catch (e) {
      expect((e as TransitionAttestationInterditeError).getStatus()).toBe(409);
      expect((e as Error).message).toBe(
        'Cette prise en charge est déjà validée : elle ne peut plus être refusée.',
      );
    }
  });
});
