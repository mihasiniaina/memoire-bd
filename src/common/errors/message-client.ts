import { HttpException } from '@nestjs/common';
import { DatabaseError, DatabaseSchemaError, UnknownDatabaseError } from './database.errors.js';
import { traduireCorps } from './messages-fr.js';
import { SoftDeleteError } from './soft-delete.errors.js';

/** Message français d'une erreur, sans détail interne : le même que celui de l'API. */
export function messageClient(erreur: unknown): string {
  if (erreur instanceof HttpException) {
    const corps = traduireCorps(erreur.getResponse());
    const message = typeof corps === 'string' ? corps : (corps as { message?: unknown }).message;
    if (Array.isArray(message)) return message.join(' ');
    if (typeof message === 'string') return message;
  }
  if (erreur instanceof SoftDeleteError) return erreur.message;
  const interne = erreur instanceof UnknownDatabaseError || erreur instanceof DatabaseSchemaError;
  if (erreur instanceof DatabaseError && !interne) return erreur.message;
  return 'Une erreur interne est survenue.';
}
