import type { PrismaClient } from '../../generated/prisma/client.js';
import type { EcritureCapturee } from './notification-context.service.js';

const ECRITURES_UNITAIRES = new Set(['create', 'update', 'upsert', 'delete']);
const MODELES_IGNORES = new Set(['Notification', 'NotificationDestinataire']);

/**
 * Capture les écritures unitaires de la requête (modèle, clé, ligne) pour que
 * l'intercepteur connaisse la ressource notifiée sans que les cas d'usage
 * aient à la renvoyer. Les écritures en lot ne désignent pas une ressource.
 */
export function createNotificationExtension<T extends PrismaClient>(
  base: T,
  capturer: (ecriture: EcritureCapturee) => void,
  cles: Readonly<Record<string, string>> = {},
): T {
  return base.$extends({
    name: 'notification',
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          const resultat = await query(args);
          if (ECRITURES_UNITAIRES.has(operation) && !MODELES_IGNORES.has(model)) {
            const ligne =
              resultat !== null && typeof resultat === 'object'
                ? (resultat as Record<string, unknown>)
                : undefined;
            const where = (args as { where?: Record<string, unknown> }).where;
            const cle = cles[model] ?? 'id';
            const valeur = ligne?.[cle] ?? where?.[cle];
            capturer({
              modele: model,
              operation,
              identifiant:
                typeof valeur === 'string' || typeof valeur === 'number' || typeof valeur === 'bigint'
                  ? String(valeur)
                  : undefined,
              ligne,
            });
          }
          return resultat;
        },
      },
    },
  }) as unknown as T;
}

const CHAMPS_LIBELLE = [
  'racineLibelle',
  'libelle',
  'nom',
  'nomPrenom',
  'raisonSociale',
  'reference',
  'code',
  'matricule',
] as const;

/** Libellé lisible d'une ligne capturée, à défaut son identifiant. */
export function libelleDe(ecriture: EcritureCapturee | undefined): string | undefined {
  const ligne = ecriture?.ligne;
  if (ligne !== undefined) {
    for (const champ of CHAMPS_LIBELLE) {
      const v = ligne[champ];
      if (typeof v === 'string' && v.trim() !== '') return v;
      if (typeof v === 'number') return String(v);
    }
  }
  return ecriture?.identifiant === undefined ? undefined : `n° ${ecriture.identifiant}`;
}

