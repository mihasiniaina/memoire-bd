import { StatutInvitation } from '../../../../generated/prisma/enums.js';
import {
  etatInvitation,
  statutsPermettant,
  TransitionInvitationInterditeError,
  type ActionInvitation,
} from './etat-invitation.js';

/** Statut d'arrivée attendu pour chaque état et chaque action ; `null` = refusé. */
const TRANSITIONS: Record<StatutInvitation, Record<ActionInvitation, StatutInvitation | null>> = {
  EN_ATTENTE: { accepter: 'ACCEPTEE', renvoyer: 'EN_ATTENTE', annuler: 'ANNULEE', expirer: 'EXPIREE' },
  ENVOYEE: { accepter: 'ACCEPTEE', renvoyer: 'EN_ATTENTE', annuler: 'ANNULEE', expirer: 'EXPIREE' },
  ECHEC: { accepter: 'ACCEPTEE', renvoyer: 'EN_ATTENTE', annuler: 'ANNULEE', expirer: null },
  EXPIREE: { accepter: 'ACCEPTEE', renvoyer: 'EN_ATTENTE', annuler: 'ANNULEE', expirer: null },
  ACCEPTEE: { accepter: null, renvoyer: null, annuler: null, expirer: null },
  ANNULEE: { accepter: null, renvoyer: null, annuler: null, expirer: null },
};

const CAS = Object.values(StatutInvitation).flatMap((statut) =>
  (Object.keys(TRANSITIONS[statut]) as ActionInvitation[]).map(
    (action) => [statut, action, TRANSITIONS[statut][action]] as const,
  ),
);

describe('EtatInvitation', () => {
  it.each(CAS)('%s, %s → %s', (statut, action, attendu) => {
    const etat = etatInvitation(statut);
    expect(etat.statut).toBe(statut);
    if (attendu === null) expect(() => etat[action]()).toThrow(TransitionInvitationInterditeError);
    else expect(etat[action]()).toBe(attendu);
    expect(statutsPermettant(action).includes(statut)).toBe(attendu !== null);
  });

  it('explique quoi faire quand le compte est déjà créé', () => {
    expect(() => etatInvitation('ACCEPTEE').annuler()).toThrow(/désactivez-le/);
    expect(() => etatInvitation('ANNULEE').renvoyer()).toThrow(/déjà annulée/);
  });
});
