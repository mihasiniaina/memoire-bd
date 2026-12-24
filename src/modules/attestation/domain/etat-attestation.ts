import { ConflictException } from '@nestjs/common';
import {
  StatutAttestation,
  type DecisionAttestation,
} from '../types/attestation.types.js';

/** Transition refusée par l'état courant de l'attestation (HTTP 409). */
export class TransitionAttestationInterditeError extends ConflictException {
  constructor(message: string) {
    super(message);
  }
}

/**
 * État d'une attestation (patron État). Chaque état décide lui-même des
 * transitions qu'il autorise :
 *
 *   EN_ATTENTE ──valider──▶ VALIDEE
 *        └──────refuser──▶ REFUSEE
 *
 * VALIDEE et REFUSEE sont des états finaux : plus aucune décision ni
 * modification possible. Pour corriger une PEC décidée, on en crée une nouvelle.
 * Seule une attestation VALIDEE peut être utilisée ; son statut ne change pas.
 */
export abstract class EtatAttestation {
  abstract readonly statut: StatutAttestation;

  /** @returns Le statut d'arrivée, ou lève une erreur si la transition est interdite. */
  valider(): DecisionAttestation {
    throw this.interdit('validée');
  }

  /** @returns Le statut d'arrivée, ou lève une erreur si la transition est interdite. */
  refuser(): DecisionAttestation {
    throw this.interdit('refusée');
  }

  /** Lève une erreur si l'attestation ne peut plus être modifiée. */
  verifierModifiable(): void {
    throw this.interdit('modifiée');
  }

  /** Lève une erreur si l'attestation n'est pas validée. */
  verifierUtilisable(): void {
    throw new TransitionAttestationInterditeError(
      `Cette prise en charge est ${LIBELLES[this.statut]} : seule une prise en charge validée peut être utilisée.`,
    );
  }

  protected interdit(action: string): TransitionAttestationInterditeError {
    return new TransitionAttestationInterditeError(
      `Cette prise en charge est ${LIBELLES[this.statut]} : elle ne peut plus être ${action}.`,
    );
  }
}

class EtatEnAttente extends EtatAttestation {
  readonly statut = StatutAttestation.EN_ATTENTE;
  override valider(): DecisionAttestation {
    return StatutAttestation.VALIDEE;
  }
  override refuser(): DecisionAttestation {
    return StatutAttestation.REFUSEE;
  }
  override verifierModifiable(): void {}
}

class EtatValidee extends EtatAttestation {
  readonly statut = StatutAttestation.VALIDEE;
  override verifierUtilisable(): void {}
}

class EtatRefusee extends EtatAttestation {
  readonly statut = StatutAttestation.REFUSEE;
}

const LIBELLES: Record<StatutAttestation, string> = {
  EN_ATTENTE: 'en attente',
  VALIDEE: 'déjà validée',
  REFUSEE: 'déjà refusée',
};

const ETATS: Record<StatutAttestation, EtatAttestation> = {
  EN_ATTENTE: new EtatEnAttente(),
  VALIDEE: new EtatValidee(),
  REFUSEE: new EtatRefusee(),
};

/** Renvoie l'objet État correspondant au statut stocké. */
export function etatAttestation(statut: StatutAttestation): EtatAttestation {
  return ETATS[statut];
}
