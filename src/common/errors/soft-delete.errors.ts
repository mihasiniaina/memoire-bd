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

export class EntityDeletedError extends SoftDeleteError {
  readonly code = 'ENTITY_DELETED';

  constructor(model: string) {
    super(
      model,
      `Entity "${model}" has been deleted; no operations are allowed.`,
    );
  }
}

export class HardDeleteForbiddenError extends SoftDeleteError {
  readonly code = 'HARD_DELETE_FORBIDDEN';

  constructor(model: string) {
    super(
      model,
      `Hard deletion is forbidden for "${model}"; use soft deletion followed by validation.`,
    );
  }
}

export class DeletionValidationRequiredError extends SoftDeleteError {
  readonly code = 'DELETION_VALIDATION_REQUIRED';

  constructor(model: string) {
    super(
      model,
      `The deletion status of "${model}" is managed by deletion requests only (/deletion-requests).`,
    );
  }
}

export class DeletionNotPendingError extends SoftDeleteError {
  readonly code = 'DELETION_NOT_PENDING';

  constructor(model: string) {
    super(model, `No pending deletion request for "${model}".`);
  }
}

/** The row is part of a pending deletion request: hidden and read-only. */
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

/** A row cannot be attached to a parent pending deletion or deleted. */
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
