import { ConflictException } from '@nestjs/common';
import { StatutInvitation } from '../../../../generated/prisma/enums.js';

/** Transition refusée par l'état courant de l'invitation (HTTP 409). */
export class TransitionInvitationInterditeError extends ConflictException {
  constructor(message: string) {
    super(message);
  }
}

/** Actions qui changent l'état d'une invitation. */
export type ActionInvitation = 'accepter' | 'renvoyer' | 'annuler' | 'expirer';

/**
 * État d'une invitation (patron État). Chaque état décide lui-même des
 * transitions qu'il autorise ; par défaut, il les refuse toutes :
 *
 *   EN_ATTENTE, ENVOYEE ──expirer──▶ EXPIREE
 *   EN_ATTENTE, ENVOYEE, ECHEC, EXPIREE
 *        ├──accepter──▶ ACCEPTEE   (compte créé ou première connexion)
 *        ├──renvoyer──▶ EN_ATTENTE
 *        └──annuler───▶ ANNULEE
 *
 * ACCEPTEE et ANNULEE sont des états finaux. Pour retirer l'accès d'une personne
 * qui a créé son compte, on désactive ce compte.
 *
 * L'état ne protège pas de deux actions simultanées : l'appelant verrouille la
 * ligne et relit le statut avant de demander la transition.
 */
export abstract class EtatInvitation {
  abstract readonly statut: StatutInvitation;

  /** @returns Le statut d'arrivée, ou lève une erreur si la transition est interdite. */
  accepter(): StatutInvitation {
    throw this.interdit('acceptée');
  }

  /** @returns Le statut d'arrivée, ou lève une erreur si la transition est interdite. */
  renvoyer(): StatutInvitation {
    throw this.interdit('renvoyée');
  }

  /** @returns Le statut d'arrivée, ou lève une erreur si la transition est interdite. */
  annuler(): StatutInvitation {
    throw this.interdit('annulée');
  }

  /** @returns Le statut d'arrivée, ou lève une erreur si la transition est interdite. */
  expirer(): StatutInvitation {
    throw this.interdit('expirée');
  }

  protected interdit(action: string): TransitionInvitationInterditeError {
    return new TransitionInvitationInterditeError(
      `Cette invitation est ${LIBELLES[this.statut]} : elle ne peut plus être ${action}.`,
    );
  }
}

/** Invitation sans réponse : la personne n'a pas encore créé son compte. */
class EtatOuvert extends EtatInvitation {
  constructor(readonly statut: StatutInvitation) {
    super();
  }
  override accepter(): StatutInvitation {
    return StatutInvitation.ACCEPTEE;
  }
  override renvoyer(): StatutInvitation {
    return StatutInvitation.EN_ATTENTE;
  }
  override annuler(): StatutInvitation {
    return StatutInvitation.ANNULEE;
  }
}

/** Invitation ouverte dont le lien peut encore servir. */
class EtatEnCours extends EtatOuvert {
  override expirer(): StatutInvitation {
    return StatutInvitation.EXPIREE;
  }
}

class EtatAcceptee extends EtatInvitation {
  readonly statut = StatutInvitation.ACCEPTEE;
  protected override interdit(): TransitionInvitationInterditeError {
    return new TransitionInvitationInterditeError(
      'Cette personne a déjà créé son compte. Pour lui retirer l’accès, désactivez-le.',
    );
  }
}

class EtatAnnulee extends EtatInvitation {
  readonly statut = StatutInvitation.ANNULEE;
}

const LIBELLES: Record<StatutInvitation, string> = {
  EN_ATTENTE: 'en attente',
  ENVOYEE: 'envoyée',
  ACCEPTEE: 'déjà acceptée',
  EXPIREE: 'expirée',
  ANNULEE: 'déjà annulée',
  ECHEC: 'en échec d’envoi',
};

const ETATS: Record<StatutInvitation, EtatInvitation> = {
  EN_ATTENTE: new EtatEnCours(StatutInvitation.EN_ATTENTE),
  ENVOYEE: new EtatEnCours(StatutInvitation.ENVOYEE),
  ECHEC: new EtatOuvert(StatutInvitation.ECHEC),
  EXPIREE: new EtatOuvert(StatutInvitation.EXPIREE),
  ACCEPTEE: new EtatAcceptee(),
  ANNULEE: new EtatAnnulee(),
};

/** Renvoie l'objet État correspondant au statut stocké. */
export function etatInvitation(statut: StatutInvitation): EtatInvitation {
  return ETATS[statut];
}

/** Statuts qui autorisent l'action, pour filtrer une requête sans répéter les règles. */
export function statutsPermettant(action: ActionInvitation): StatutInvitation[] {
  return Object.values(ETATS)
    .filter((etat) => {
      try {
        etat[action]();
        return true;
      } catch {
        return false;
      }
    })
    .map((etat) => etat.statut);
}
