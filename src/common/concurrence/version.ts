import {
  BadRequestException,
  createParamDecorator,
  HttpException,
  HttpStatus,
  PreconditionFailedException,
  type ExecutionContext,
} from '@nestjs/common';
import { ApiHeader } from '@nestjs/swagger';
import type { Request } from 'express';

/**
 * Contrôle de concurrence optimiste (C3).
 *
 * Chaque fiche renvoie sa `version` (date de dernière modification, ISO 8601).
 * Pour modifier, le client la renvoie dans l'en-tête `If-Match`. L'écriture
 * n'a lieu que si la fiche n'a pas changé depuis : sinon 412, et rien n'est
 * écrasé. Sans en-tête, la modification passe comme avant (compatibilité).
 */

/** Version publique d'une fiche à partir de sa date de modification. */
export function versionDe(updatedAt: Date): string {
  return updatedAt.toISOString();
}

/** Erreur renvoyée quand la fiche a été modifiée entre la lecture et l'écriture. */
export function versionPerimee(): PreconditionFailedException {
  return new PreconditionFailedException(
    'Cette fiche a été modifiée par quelqu’un d’autre depuis son ouverture. Rechargez-la pour voir ses nouvelles valeurs, puis refaites votre modification.',
  );
}

/** Date lue dans `If-Match`, ou `undefined` s'il est absent ou vaut `*`. */
function lireVersion(context: ExecutionContext): Date | undefined {
  const brut = context.switchToHttp().getRequest<Request>().header('if-match');
  if (!brut || brut.trim() === '*') return undefined;
  const valeur = brut.trim().replace(/^W\//, '').replace(/^"|"$/g, '');
  const date = new Date(valeur);
  if (Number.isNaN(date.getTime())) {
    throw new BadRequestException('En-tête If-Match invalide : version attendue au format ISO 8601.');
  }
  return date;
}

/**
 * Lit l'en-tête `If-Match` et le convertit en date, ou `undefined` s'il est absent.
 * Accepte la forme ETag (`"…"`, `W/"…"`).
 *
 * @throws BadRequestException si la valeur n'est pas une date valide.
 */
export const VersionAttendue = createParamDecorator(
  (_: unknown, context: ExecutionContext): Date | undefined => lireVersion(context),
);

/**
 * Comme `VersionAttendue`, mais l'en-tête est exigé : pour une décision définitive,
 * qui doit porter sur la fiche réellement affichée.
 *
 * @throws HttpException (428) si l'en-tête est absent ou vaut `*`.
 */
export const VersionObligatoire = createParamDecorator(
  (_: unknown, context: ExecutionContext): Date => {
    const version = lireVersion(context);
    if (!version) {
      throw new HttpException(
        'La version de la fiche consultée est obligatoire (en-tête If-Match). Rechargez la page, puis recommencez.',
        HttpStatus.PRECONDITION_REQUIRED,
      );
    }
    return version;
  },
);

/** Documente l'en-tête `If-Match` dans Swagger. */
export const ApiIfMatch = ({ obligatoire = false } = {}) =>
  ApiHeader({
    name: 'If-Match',
    required: obligatoire,
    description:
      'Version de la fiche lue (champ `version`). Si elle a changé depuis, la modification est refusée (412).',
  });

/** Client minimal capable d'exécuter une requête brute (transaction Prisma). */
type ClientBrut = {
  $queryRawUnsafe<T = unknown>(query: string, ...values: unknown[]): Promise<T>;
};

/**
 * Verrouille la ligne jusqu'à la fin de la transaction (`FOR UPDATE`) et vérifie
 * qu'elle n'a pas changé depuis la version attendue. À appeler en premier dans la
 * transaction de modification : une modification concurrente attend le verrou,
 * puis échoue à son tour sur la version.
 *
 * @param table - Table qualifiée, en dur dans le code (ex. `"pec"."attestations"`).
 * @param colonneId - Colonne d'identifiant, en dur dans le code.
 * @throws PreconditionFailedException (412) si la version ne correspond plus.
 */
export async function verifierVersion(
  tx: ClientBrut,
  table: string,
  colonneId: string,
  id: unknown,
  attendue?: Date,
): Promise<void> {
  if (!attendue) return;
  // Prisma stocke les dates en UTC dans des colonnes sans fuseau : on formate en
  // ISO côté base pour ne pas dépendre du fuseau du serveur Node.
  const lignes = await tx.$queryRawUnsafe<{ version: string }[]>(
    `SELECT to_char("updated_at", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS version
       FROM ${table} WHERE "${colonneId}" = $1 FOR UPDATE`,
    id,
  );
  // Ligne absente : le cas d'usage lève son propre 404 juste après.
  if (lignes.length === 0) return;
  if (lignes[0].version !== attendue.toISOString()) {
    throw versionPerimee();
  }
}
