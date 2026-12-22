import { libelleEntite, libelleReference, majuscule } from './entity-labels.js';

/* ========================================================================== */
/* Base class                                                                 */
/* ========================================================================== */

/** Base des erreurs de base de données traduites depuis Prisma ; `cause` conserve l'erreur d'origine. */
export abstract class DatabaseError extends Error {
  constructor(message: string, cause?: unknown) {
    super(message, { cause });
    // Le nom de la sous-classe (ex. « UniqueConstraintError ») sert dans les logs et les réponses.
    this.name = this.constructor.name;
  }
}

/* ========================================================================== */
/* 1. Connection / infrastructure errors (5xx)                                */
/*    Never expose technical details to clients; only log them.               */
/* ========================================================================== */

/** Erreurs de connexion ou d'infrastructure (5xx) : détails jamais exposés au client. */
export abstract class DatabaseConnectionError extends DatabaseError {}

/** Base injoignable ou connexion fermée. Prisma : P1001, P1017. */
export class DatabaseUnavailableError extends DatabaseConnectionError {
  constructor(cause?: unknown) {
    super('La base de données est indisponible. Réessayez dans un instant.', cause);
  }
}

/** Délai dépassé pour la connexion ou l'opération. Prisma : P1002, P1008. */
export class DatabaseTimeoutError extends DatabaseConnectionError {
  constructor(cause?: unknown) {
    super('La base de données ne répond pas à temps. Réessayez dans un instant.', cause);
  }
}

/** Pool de connexions épuisé. Prisma : P2024. */
export class ConnectionPoolExhaustedError extends DatabaseConnectionError {
  constructor(cause?: unknown) {
    super('Le serveur est surchargé. Réessayez dans un instant.', cause);
  }
}

/** Identifiants de la base refusés. Prisma : P1000, SQLSTATE 28P01. */
export class DatabaseAuthenticationError extends DatabaseConnectionError {
  constructor(cause?: unknown) {
    super('La base de données est indisponible. Réessayez dans un instant.', cause);
  }
}

/* ========================================================================== */
/* 2. Transaction errors                                                      */
/* ========================================================================== */

/** Erreurs liées aux transactions (HTTP 409). */
export abstract class TransactionError extends DatabaseError {}

/** Transaction interactive expirée ou ayant dépassé son délai. Prisma : P2028. */
export class TransactionTimeoutError extends TransactionError {
  constructor(cause?: unknown) {
    super('L’opération a pris trop de temps et a été annulée. Réessayez.', cause);
  }
}

/**
 * Conflit d'écriture, interblocage ou échec de sérialisation.
 * Prisma : P2034, SQLSTATE 40001 / 40P01.
 * L'opération peut généralement être relancée.
 */
export class TransactionConflictError extends TransactionError {
  constructor(cause?: unknown) {
    super('Une autre opération a modifié les mêmes données en même temps. Réessayez.', cause);
  }
}

/* ========================================================================== */
/* 3. Database constraint errors (primary key, unique, foreign key, NOT NULL) */
/* ========================================================================== */

/** Violation d'une contrainte de la base (clé primaire, unicité, clé étrangère, NOT NULL, CHECK). */
export abstract class ConstraintError extends DatabaseError {
  constructor(
    public readonly entity: string,
    message: string,
    cause?: unknown,
  ) {
    super(message, cause);
  }
}

/**
 * Doublon sur une clé primaire ou une contrainte d'unicité
 * (matricule, numConjoint, numEnfant, codeCategory...).
 * Prisma : P2002, SQLSTATE 23505.
 */
export class UniqueConstraintError extends ConstraintError {
  constructor(
    entity: string,
    public readonly fields: string[] = [],
    cause?: unknown,
  ) {
    super(
      entity,
      `${majuscule(libelleEntite(entity))} existe déjà.`,
      cause,
    );
  }
}

/**
 * Clé étrangère invalide (référence absente) ou enregistrement encore référencé
 * (suppression d'une Personne liée à un Agent, structureID inexistant, etc.).
 * Prisma : P2003, SQLSTATE 23503.
 */
export class ForeignKeyError extends ConstraintError {
  constructor(
    entity: string,
    public readonly field?: string,
    cause?: unknown,
    /**
     * `reference` : l'élément visé n'existe pas (insertion ou modification, HTTP 422) ;
     * `utilise` : la ligne est encore référencée ailleurs (suppression, HTTP 409).
     */
    public readonly cas?: 'reference' | 'utilise',
  ) {
    super(entity, messageCleEtrangere(entity, field, cas), cause);
  }
}

function messageCleEtrangere(
  entity: string,
  field: string | undefined,
  cas: 'reference' | 'utilise' | undefined,
): string {
  const cible = libelleReference(field);
  if (cas === 'reference') {
    return cible
      ? `${majuscule(cible)} indiqué(e) n’existe pas.`
      : `Un élément indiqué pour ${libelleEntite(entity)} n’existe pas.`;
  }
  if (cas === 'utilise') {
    return `${majuscule(libelleEntite(entity))} est encore utilisé(e) par d’autres données.`;
  }
  return `Référence invalide, ou ${libelleEntite(entity)} est encore utilisé(e) par d’autres données.`;
}

/** Champ obligatoire manquant (valeur NULL). Prisma : P2011, SQLSTATE 23502. */
export class NotNullConstraintError extends ConstraintError {
  constructor(
    entity: string,
    public readonly fields: string[] = [],
    cause?: unknown,
  ) {
    super(
      entity,
      `Un champ obligatoire de ${libelleEntite(entity)} est manquant.`,
      cause,
    );
  }
}

/* ========================================================================== */
/* 4. CHECK constraint errors                                                  */
/*    CHECK constraints are defined manually in SQL migrations and must have   */
/*    an explicit name. The readable message comes from CHECK_CONSTRAINT_MESSAGES. */
/* ========================================================================== */

/**
 * Violation d'une contrainte CHECK. SQLSTATE 23514 (Prisma : P2004 ou erreur inconnue).
 * - constraintName : nom SQL de la contrainte (ex. « chk_agent_date_entree »)
 * - userMessage : message lisible associé, s'il existe dans CHECK_CONSTRAINT_MESSAGES
 */
export class CheckConstraintError extends ConstraintError {
  constructor(
    entity: string,
    public readonly constraintName?: string,
    public readonly userMessage?: string,
    cause?: unknown,
  ) {
    super(
      entity,
      userMessage ??
        `Les données de ${libelleEntite(entity)} ne respectent pas une règle de cohérence.`,
      cause,
    );
  }
}

/* ========================================================================== */
/* 5. Field errors (invalid column value)                                       */
/*    Often indicates missing validation in the DTOs.                          */
/* ========================================================================== */

/** Valeur de colonne invalide ; signale souvent une validation manquante dans les DTO (HTTP 400). */
export abstract class FieldError extends DatabaseError {
  constructor(
    public readonly entity: string,
    public readonly field: string | undefined,
    message: string,
    cause?: unknown,
  ) {
    super(message, cause);
  }
}

/** Valeur plus longue que la colonne (ex. varchar(50)). Prisma : P2000, SQLSTATE 22001. */
export class ValueTooLongError extends FieldError {
  constructor(entity: string, field?: string, cause?: unknown) {
    super(
      entity,
      field,
      `Une valeur saisie pour ${libelleEntite(entity)} est trop longue.`,
      cause,
    );
  }
}

/** Valeur numérique ou date hors plage (ex. entier trop grand). Prisma : P2020, SQLSTATE 22003. */
export class ValueOutOfRangeError extends FieldError {
  constructor(entity: string, field?: string, cause?: unknown) {
    super(
      entity,
      field,
      `Une valeur saisie pour ${libelleEntite(entity)} est hors des limites autorisées.`,
      cause,
    );
  }
}

/**
 * Valeur mal formée : mauvais type, date invalide ou valeur d'enum inconnue.
 * Prisma : P2023, SQLSTATE 22P02 / 22007 / 22008.
 */
export class InvalidValueFormatError extends FieldError {
  constructor(entity: string, field?: string, cause?: unknown) {
    super(
      entity,
      field,
      `Une valeur saisie pour ${libelleEntite(entity)} a un format invalide.`,
      cause,
    );
  }
}

/* ========================================================================== */
/* 6. Record errors                                                           */
/* ========================================================================== */

/** Enregistrement introuvable ou relation impossible (HTTP 404). */
export abstract class RecordError extends DatabaseError {
  constructor(
    public readonly entity: string,
    message: string,
    cause?: unknown,
  ) {
    super(message, cause);
  }
}

/** Enregistrement introuvable lors d'un update, delete ou findUniqueOrThrow. Prisma : P2025. */
export class RecordNotFoundError extends RecordError {
  constructor(entity: string, cause?: unknown) {
    super(entity, `${majuscule(libelleEntite(entity))} est introuvable.`, cause);
  }
}

/** Enregistrement lié introuvable (ex. `connect` vers un ID inexistant). Prisma : P2018. */
export class RelatedRecordNotFoundError extends RecordError {
  constructor(entity: string, cause?: unknown) {
    super(entity, `Un élément lié à ${libelleEntite(entity)} est introuvable.`, cause);
  }
}

/** La modification violerait une relation obligatoire entre deux modèles. Prisma : P2014. */
export class RequiredRelationViolationError extends RecordError {
  constructor(entity: string, cause?: unknown) {
    super(
      entity,
      `Cette modification casserait un lien obligatoire de ${libelleEntite(entity)}.`,
      cause,
    );
  }
}

/* ========================================================================== */
/* 7. Schema errors (deployment issue, not a data issue)                       */
/* ========================================================================== */

/** Problème de déploiement (schéma), pas de données : détails jamais exposés au client. */
export abstract class DatabaseSchemaError extends DatabaseError {}

/**
 * Table ou colonne absente : migration non appliquée ou client Prisma désynchronisé.
 * Prisma : P2021, P2022, SQLSTATE 42P01 / 42703.
 */
export class SchemaMismatchError extends DatabaseSchemaError {
  constructor(cause?: unknown) {
    super('Le schéma de la base ne correspond pas à l’application.', cause);
  }
}

/* ========================================================================== */
/* 8. Unrecognized error                                                      */
/* ========================================================================== */

/** Erreur de base que le traducteur ne sait pas classer : la journaliser, ne jamais en exposer les détails. */
export class UnknownDatabaseError extends DatabaseError {
  constructor(cause?: unknown) {
    super('Erreur inattendue de la base de données.', cause);
  }
}
