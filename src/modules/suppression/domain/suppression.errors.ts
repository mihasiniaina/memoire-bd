import { SoftDeleteError } from '../../../common/errors/soft-delete.errors.js';

/** Erreurs du cycle des demandes de suppression, avec leur statut HTTP. */
export abstract class DemandeSuppressionError extends SoftDeleteError {
  abstract readonly status: number;
  constructor(
    model: string,
    message: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(model, message);
  }
}

/** La ligne visée n'existe pas ou est déjà supprimée (404). */
export class LigneIntrouvableError extends DemandeSuppressionError {
  readonly code = 'LIGNE_INTROUVABLE';
  readonly status = 404;
  constructor(model: string, identifiant: string) {
    super(model, `${model} ${identifiant} introuvable ou déjà supprimé.`);
  }
}

/** La ligne figure déjà dans une demande en attente. */
export class DejaEnDemandeError extends DemandeSuppressionError {
  readonly code = 'DEJA_EN_DEMANDE_SUPPRESSION';
  readonly status = 409;
  constructor(model: string, libelle: string, demandeId: number | null) {
    super(
      model,
      demandeId
        ? `${libelle} fait déjà partie de la demande de suppression n° ${demandeId}.`
        : `${libelle} fait déjà l’objet d’une demande de suppression.`,
      { demandeId },
    );
  }
}

/** Demande sans filles alors que des filles existent encore. */
export class FillesActivesError extends DemandeSuppressionError {
  readonly code = 'FILLES_ACTIVES';
  readonly status = 409;
  constructor(
    model: string,
    filles: { modele: string; type: string; libelle: string }[],
  ) {
    super(
      model,
      `Suppression impossible sans ses éléments dépendants : ${filles
        .map((fille) => `${fille.type} « ${fille.libelle} »`)
        .join(', ')}.`,
      { filles },
    );
  }
}

/**
 * La ligne est encore utilisée par des éléments qui ne peuvent pas être supprimés
 * avec elle (D21) : la suppression est refusée dès la demande.
 */
export class EncoreUtiliseError extends DemandeSuppressionError {
  readonly code = 'ENCORE_UTILISE';
  readonly status = 409;
  constructor(
    model: string,
    libelle: string,
    filles: { modele: string; type: string; libelle: string }[],
    conseil: string,
  ) {
    const apercu = filles.slice(0, 5).map((f) => `« ${f.libelle} »`).join(', ');
    const reste = filles.length > 5 ? ` et ${filles.length - 5} autre(s)` : '';
    super(
      model,
      `${model} « ${libelle} » est encore utilisé par ${filles.length} ${filles[0]?.type.toLowerCase() ?? 'élément'}(s) : ${apercu}${reste}. ${conseil}`,
      { filles },
    );
  }
}

/** La demande de suppression n'existe pas (404). */
export class DemandeIntrouvableError extends DemandeSuppressionError {
  readonly code = 'DEMANDE_INTROUVABLE';
  readonly status = 404;
  constructor(demandeId: number) {
    super('DemandeSuppression', `Demande de suppression n° ${demandeId} introuvable.`);
  }
}

/** La demande n'est plus en attente (409). */
export class DemandeDejaTraiteeError extends DemandeSuppressionError {
  readonly code = 'DEMANDE_DEJA_TRAITEE';
  readonly status = 409;
  constructor(demandeId: number, statut: string) {
    super(
      'DemandeSuppression',
      `La demande de suppression n° ${demandeId} n’est plus en attente (${statut.toLowerCase()}).`,
    );
  }
}

/** De nouvelles lignes dépendantes sont apparues depuis la demande. */
export class DemandePerimeeError extends DemandeSuppressionError {
  readonly code = 'DEMANDE_PERIMEE';
  readonly status = 409;
  constructor(demandeId: number, nouvelles: string[]) {
    super(
      'DemandeSuppression',
      `La demande n° ${demandeId} n’est plus à jour : ${nouvelles.join(', ')} ajouté(s) depuis. Rejetez-la puis refaites la demande.`,
      { nouvelles },
    );
  }
}

/** L'utilisateur ne peut pas prendre cette décision sur la demande (403). */
export class DecisionInterditeError extends DemandeSuppressionError {
  readonly code = 'DECISION_INTERDITE';
  readonly status = 403;
  constructor(message: string) {
    super('DemandeSuppression', message);
  }
}

/** Le motif de la demande est vide. */
export class MotifObligatoireError extends DemandeSuppressionError {
  readonly code = 'MOTIF_OBLIGATOIRE';
  readonly status = 400;
  constructor() {
    super('DemandeSuppression', 'Le motif de la suppression est obligatoire.');
  }
}
