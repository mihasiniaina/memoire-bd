/** Base des erreurs de suppression logique ; `code` est stable et exposé à l'API. */
export abstract class SoftDeleteError extends Error {
  abstract readonly code: string;

  constructor(
    public readonly model: string,
    message: string,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

/** L'entité est supprimée : aucune opération n'est permise (HTTP 410). */
export class EntityDeletedError extends SoftDeleteError {
  readonly code = 'ENTITY_DELETED';

  constructor(model: string) {
    super(
      model,
      `Entity "${model}" has been deleted; no operations are allowed.`,
    );
  }
}

/** La suppression physique est interdite : passer par la suppression logique puis sa validation. */
export class HardDeleteForbiddenError extends SoftDeleteError {
  readonly code = 'HARD_DELETE_FORBIDDEN';

  constructor(model: string) {
    super(
      model,
      `La suppression définitive est interdite (${model}) : passez par une demande de suppression.`,
    );
  }
}

/** Le statut de suppression ne se modifie que via les demandes de suppression. */
export class DeletionValidationRequiredError extends SoftDeleteError {
  readonly code = 'DELETION_VALIDATION_REQUIRED';

  constructor(model: string) {
    super(
      model,
      `Le statut de suppression (${model}) ne se modifie que par une demande de suppression.`,
    );
  }
}

/** Aucune demande de suppression en attente pour cette entité. */
export class DeletionNotPendingError extends SoftDeleteError {
  readonly code = 'DELETION_NOT_PENDING';

  constructor(model: string) {
    super(model, `Aucune demande de suppression en attente (${model}).`);
  }
}

/** L'élément fait partie d'une demande de suppression en attente : masqué et en lecture seule. */
export class EntityPendingDeletionError extends SoftDeleteError {
  readonly code = 'EN_DEMANDE_SUPPRESSION';
  readonly status = 409;
  readonly details: { demandeId: number | null };

  constructor(model: string, demandeId: number | null) {
    super(
      model,
      demandeId
        ? `Cet élément (${model}) est en attente de suppression (demande n° ${demandeId}).`
        : `Cet élément (${model}) est en attente de suppression.`,
    );
    this.details = { demandeId };
  }
}

/** Impossible de rattacher un élément à un parent supprimé ou en attente de suppression. */
export class ParentUnavailableError extends SoftDeleteError {
  readonly code = 'PARENT_INDISPONIBLE';
  readonly status = 409;
  readonly details: { parent: string; demandeId: number | null };

  constructor(model: string, parent: string, demandeId: number | null) {
    super(
      model,
      demandeId
        ? `Impossible de rattacher cet élément (${model}) à ${parent} : en attente de suppression (demande n° ${demandeId}).`
        : `Impossible de rattacher cet élément (${model}) à ${parent} : il a été supprimé.`,
    );
    this.details = { parent, demandeId };
  }
}
