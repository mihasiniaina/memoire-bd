import { config } from 'dotenv';
import {
  bool,
  cleanEnv,
  port,
  str,
  num,
  url,
  makeValidator,
  EnvError,
  EnvMissingError,
} from 'envalid';
import {
  EnvValidationError,
  EnvInvalidKeyError,
  EnvMissingKeyError,
  InvalidDirNameError,
} from '../errors/env.validation.error.js';

/**
 * Une variable déjà définie garde sa valeur. Le conteneur de développement ne lit `.devcontainer/.env`
 * qu'à sa création : le relire ici prend en compte ce qui a été ajouté depuis, au redémarrage de l'API.
 */
config({ path: process.env.DOTENV_CONFIG_PATH ?? ['.env', '.devcontainer/.env'], quiet: true });

const DEFAULT_MAX_IMAGE_SIZE = 2 * 1024 * 1024;

const SAFE_DIR_NAME = /^[A-Za-z0-9_-]+$/;

/** Limite les sous-dossiers de stockage configurables à un seul segment de chemin sûr. */
const dirName = makeValidator<string>((input) => {
  if (!SAFE_DIR_NAME.test(input)) {
    throw new InvalidDirNameError(input);
  }
  return input;
});

/** Exige un secret base64url qui se décode en exactement 32 octets. */
const cle32Octets = makeValidator<string>((input) => {
  let decoded: Buffer;
  try {
    decoded = Buffer.from(input, 'base64url');
  } catch {
    throw new Error('La clé doit être encodée en base64url.');
  }
  if (decoded.length !== 32) {
    throw new Error('La clé doit contenir exactement 32 octets.');
  }
  return input;
});

const validators = {
  NODE_ENV: str({
    choices: ['development', 'production'],
    default: 'development',
  }),
  DB_HOST: str({ default: 'localhost' }),
  DB_PORT: port({ default: 5432 }),
  DB_NAME: str({ default: 'cem_facturation' }),
  DB_USER: str({ default: 'postgres' }),
  DB_PASSWORD: str({ default: 'postgres' }),

  APP_BASE_URL: url({ default: 'http://localhost:3000' }),
  FRONTEND_BASE_URL: url({ default: 'http://localhost:5173' }),
  /** Domaines d'e-mail autorisés pour les comptes, séparés par des virgules. */
  DOMAINES_EMAIL_AUTORISES: str({ default: 'gmail.com' }),
  /** Fenêtre autorisée pour la date d'une PEC, en jours avant et après aujourd'hui. */
  PEC_JOURS_PASSE_MAX: num({ default: 365 }),
  PEC_JOURS_FUTUR_MAX: num({ default: 30 }),
  /** Durée de validité d'une attestation, en jours après sa validation. */
  PEC_VALIDITE_JOURS: num({ default: 30 }),

  KEYCLOAK_URL: url({ default: 'http://localhost:8080' }),
  KEYCLOAK_REALM: str({ default: 'cem' }),
  KEYCLOAK_BFF_CLIENT_ID: str({ default: 'frais-medicaux-cem-bff' }),
  KEYCLOAK_BFF_CLIENT_SECRET: str({ default: 'dev-bff-secret' }),
  KEYCLOAK_ADMIN_CLIENT_ID: str({ default: 'frais-medicaux-cem-admin' }),
  KEYCLOAK_ADMIN_CLIENT_SECRET: str({ default: 'dev-admin-secret' }),
  KEYCLOAK_TIMEOUT_MS: num({ default: 10000 }),
  // Requêtes HTTP plus longues que ce seuil (ms) journalisées en avertissement ; 0 désactive.
  REQUETE_LENTE_MS: num({ default: 500 }),
  KEYCLOAK_INVITATION_TTL_SECONDS: num({ default: 7 * 24 * 60 * 60 }),

  SESSION_COOKIE_NAME: str({ default: 'cem_session' }),
  SESSION_COOKIE_SECURE: bool({ default: false }),
  // S5 : documentation Swagger (/docs, /docs-json) servie en développement
  // seulement ; en production, elle exposerait la carte complète de l'API.
  SWAGGER_ACTIF: bool({ default: false, devDefault: true }),
  SESSION_IDLE_TTL_SECONDS: num({ default: 30 * 60 }),
  SESSION_ABSOLUTE_TTL_SECONDS: num({ default: 15 * 24 * 60 * 60 }),
  SESSION_ENCRYPTION_KEY: cle32Octets({
    default: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
  }),

  STORAGE_ROOT: str({ default: 'data' }),
  UPLOAD_MAX_IMAGE_SIZE: num({ default: DEFAULT_MAX_IMAGE_SIZE }),
  UPLOAD_MAX_PDF_SIZE: num({ default: 10 * 1024 * 1024 }),
  STORAGE_PDF_DIR: dirName({ default: 'pdf' }),
  STORAGE_PDF_ATTESTATION_DIR: dirName({ default: 'attestations' }),
  STORAGE_PDF_CONVENTION_DIR: dirName({ default: 'conventions' }),
  STORAGE_IMAGES_DIR: dirName({ default: 'images' }),
  STORAGE_CARTES_PROFESSIONNELLES_DIR: dirName({
    default: 'cartes-professionnelles',
  }),
  STORAGE_CARTES_SOCIALES_DIR: dirName({ default: 'cartes-sociales' }),

  TRANSACTION_MAX_WAIT: num({ default: 10000 }),
  TRANSACTION_TIMEOUT: num({ default: 10000 }),

  RABBITMQ_URL: str({ default: 'amqp://fmcem:fmcem@localhost:5672' }),
  /** Période du relais de secours de l'outbox des notifications. */
  NOTIFICATION_RELAIS_INTERVALLE_MS: num({ default: 3000 }),
  /**
   * Vrai : le flux SSE est servi par l'API elle-même. Faux : il est servi
   * seulement par le service séparé (`main-notifications.ts`).
   */
  NOTIFICATION_TEMPS_REEL_INTEGRE: bool({ default: true }),
  NOTIFICATION_PORT: port({ default: 3002 }),
  NOTIFICATION_RETENTION_LUES_JOURS: num({ default: 15 }),
  NOTIFICATION_RETENTION_NON_LUES_JOURS: num({ default: 45 }),

  /** Clé de l'API Gemini, lue par le serveur seulement. Vide : l'assistant dit qu'il est mal configuré. */
  GEMINI_API_KEY: str({ default: '' }),
  ASSISTANT_MODELE: str({ default: 'gemini-3.5-flash-lite' }),
};

/** Convertit les erreurs envalid en erreurs de démarrage propres à l'application. */
const toError = (key: string, err: unknown): Error => {
  if (err instanceof EnvMissingError) return new EnvMissingKeyError(key);
  if (err instanceof InvalidDirNameError) {
    return new EnvInvalidKeyError(
      key,
      `Invalid environment variable: ${key} - ${err.message}`,
    );
  }
  if (err instanceof EnvError) {
    return new EnvInvalidKeyError(
      key,
      `Invalid environment variable: ${key} - ${err.message}`,
    );
  }
  return new EnvValidationError(
    `Unexpected error for environment variable: ${key}`,
  );
};

const cleaned = cleanEnv(process.env, validators, {
  /** Regroupe les variables invalides en une seule erreur de démarrage explicite. */
  reporter: ({ errors }) => {
    const list = Object.entries(errors).map(([key, err]) => toError(key, err));
    if (list.length === 0) return;

    const details = list.map((e) => `  - ${e.message}`).join('\n');
    throw new EnvValidationError(
      `Environment validation failed with ${list.length} error(s):\n${details}`,
      list,
    );
  },
});

const { DB_USER, DB_PASSWORD, DB_HOST, DB_PORT, DB_NAME } = cleaned;

const DATABASE_URL =
  `postgresql://${encodeURIComponent(DB_USER)}:${encodeURIComponent(DB_PASSWORD)}` +
  `@${DB_HOST}:${DB_PORT}/${DB_NAME}`;

/** Retire les « / » finaux d'une URL. */
const withoutTrailingSlash = (value: string): string => value.replace(/\/+$/, '');

const KEYCLOAK_ISSUER =
  `${withoutTrailingSlash(cleaned.KEYCLOAK_URL)}/realms/${cleaned.KEYCLOAK_REALM}`;
const APP_BASE_URL = withoutTrailingSlash(cleaned.APP_BASE_URL);
const FRONTEND_BASE_URL = withoutTrailingSlash(cleaned.FRONTEND_BASE_URL);
const KEYCLOAK_CALLBACK_URL = `${APP_BASE_URL}/auth/callback`;
const KEYCLOAK_REGISTRATION_CALLBACK_URL = `${APP_BASE_URL}/auth/registration/complete`;

const INSECURE_DEFAULTS: Readonly<Record<string, readonly string[]>> = {
  KEYCLOAK_BFF_CLIENT_SECRET: ['dev-bff-secret', 'change-me'],
  KEYCLOAK_ADMIN_CLIENT_SECRET: ['dev-admin-secret', 'change-me'],
  SESSION_ENCRYPTION_KEY: ['AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'],
};

if (cleaned.NODE_ENV === 'production') {
  const insecure = Object.entries(INSECURE_DEFAULTS).filter(([key, values]) => {
    const value = (cleaned as Record<string, unknown>)[key];
    return typeof value === 'string' && values.includes(value);
  });
  if (insecure.length > 0) {
    const details = insecure.map(([key]) => `  - ${key}`).join('\n');
    throw new EnvValidationError(
      `Les secrets suivants doivent être configurés en production:\n${details}`,
    );
  }
}

/** Configuration validée et figée, enrichie des URL dérivées (base, Keycloak, callbacks). */
export const env = Object.freeze({
  ...cleaned,
  DATABASE_URL,
  APP_BASE_URL,
  FRONTEND_BASE_URL,
  KEYCLOAK_ISSUER,
  KEYCLOAK_CALLBACK_URL,
  KEYCLOAK_REGISTRATION_CALLBACK_URL,
});
