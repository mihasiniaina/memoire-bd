/** Clé CLS portant l'identifiant de l'utilisateur à l'origine de la requête. */
export const AUDIT_ACTOR_KEY = Symbol('audit.actorId');

/**
 * Utilisateur technique `SYSTEME` créé par la migration d'audit. C'est la
 * valeur par défaut des colonnes `created_by`/`updated_by` pour les écritures
 * sans utilisateur (seed, batch, connexion initiale).
 */
export const SYSTEM_USER_ID = 0;

/** Clé CLS portant le libellé métier de l'action en cours (`@ActionMetier`). */
export const JOURNAL_ACTION_KEY = Symbol('journal.action');
