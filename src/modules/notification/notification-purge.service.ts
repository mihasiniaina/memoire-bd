import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { env } from '../../common/settings/env.validator.js';
import { StatutNotification } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infrastructure/prisma/prisma.service.js';

const JOUR_MS = 24 * 60 * 60 * 1000;
/** Verrou consultatif : une seule instance purge à la fois. */
const VERROU_PURGE = 7_311_001;

/** Nombre de lignes supprimées par catégorie lors d'une purge. */
export interface BilanPurge {
  lues: number;
  nonLues: number;
  notifications: number;
}

/**
 * Purge quotidienne :
 * - une notification lue disparaît `NOTIFICATION_RETENTION_LUES_JOURS` après
 *   sa lecture (et non sa création : une ancienne notification lue hier reste
 *   consultable) ;
 * - une notification non lue disparaît
 *   `NOTIFICATION_RETENTION_NON_LUES_JOURS` après sa création ;
 * - une notification sans plus aucun destinataire est supprimée, sauf si le
 *   relais ne l'a pas encore publiée.
 */
@Injectable()
export class NotificationPurgeService {
  private readonly logger = new Logger(NotificationPurgeService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Lance la purge chaque jour à 3 h 30 ; un échec est journalisé sans être relancé. */
  @Cron('0 30 3 * * *', { name: 'purge-notifications' })
  async purgerPlanifiee(): Promise<void> {
    try {
      const bilan = await this.purger();
      if (bilan !== null) {
        this.logger.log(
          `Purge : ${bilan.lues} lues, ${bilan.nonLues} non lues, ${bilan.notifications} notifications`,
        );
      }
    } catch (erreur) {
      this.logger.error(
        'Purge des notifications échouée',
        erreur instanceof Error ? erreur.stack : String(erreur),
      );
    }
  }

  /** Renvoie `null` si une autre instance purge déjà. */
  async purger(maintenant = new Date()): Promise<BilanPurge | null> {
    const limiteLues = new Date(maintenant.getTime() - env.NOTIFICATION_RETENTION_LUES_JOURS * JOUR_MS);
    const limiteNonLues = new Date(
      maintenant.getTime() - env.NOTIFICATION_RETENTION_NON_LUES_JOURS * JOUR_MS,
    );

    return this.prisma.$transaction(async (tx) => {
      const [{ obtenu }] = await tx.$queryRaw<{ obtenu: boolean }[]>`
        SELECT pg_try_advisory_xact_lock(${VERROU_PURGE}) AS obtenu`;
      if (!obtenu) return null;

      const lues = await tx.notificationDestinataire.deleteMany({
        where: { statut: StatutNotification.LUE, lueLe: { lt: limiteLues } },
      });
      const nonLues = await tx.notificationDestinataire.deleteMany({
        where: { statut: StatutNotification.NON_LUE, creeeLe: { lt: limiteNonLues } },
      });
      const notifications = await tx.notification.deleteMany({
        where: { destinataires: { none: {} }, publieeLe: { not: null } },
      });
      return { lues: lues.count, nonLues: nonLues.count, notifications: notifications.count };
    });
  }
}
