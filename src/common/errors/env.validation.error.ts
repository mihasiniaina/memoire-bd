/** Échec de validation des variables d'environnement au démarrage ; regroupe les erreurs détaillées. */
export class EnvValidationError extends Error {
  public readonly errors: readonly Error[];

  constructor(message: string, errors: readonly Error[] = []) {
    super(message);
    this.name = 'EnvValidationError';
    this.errors = errors;
    Error.captureStackTrace?.(this, this.constructor);
  }
}

/** Variable d'environnement obligatoire absente. */
export class EnvMissingKeyError extends EnvValidationError {
  public readonly key: string;

  constructor(key: string, message = `Missing environment variable: ${key}`) {
    super(message);
    this.name = 'EnvMissingKeyError';
    this.key = key;
  }
}

/** Variable d'environnement présente mais invalide. */
export class EnvInvalidKeyError extends EnvValidationError {
  public readonly key: string;

  constructor(key: string, message = `Invalid environment variable: ${key}`) {
    super(message);
    this.name = 'EnvInvalidKeyError';
    this.key = key;
  }
}

/** Nom de dossier de stockage invalide (un seul niveau, lettres, chiffres, « _ » et « - »). */
export class InvalidDirNameError extends EnvValidationError {
  public readonly value: string;

  constructor(
    value: string,
    message = `"${value}" is invalid: only letters, digits, "_" and "-" are allowed (a single directory level)`,
  ) {
    super(message);
    this.name = 'InvalidDirNameError';
    this.value = value;
  }
}
