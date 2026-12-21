import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { env } from '../../common/settings/env.validator.js';
import {
  ECHANGE_NOTIFICATIONS,
  EventPublisher,
} from '../../infrastructure/messaging/event-publisher.js';
import { PrismaService } from '../../infrastructure/prisma/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';

/** Notifications réservées et publiées par tour. */
export const TAILLE_LOT = 100;

/** Message publié sur l'échange `notifications`, lu par le service temps réel. */
export interface MessageNotification {
  id: string;
  type: string;
  action: string;
  categorie: string;
  ressourceType: string;
  ressourceId: string | null;
  cliquable: boolean;
  niveau: string;
  titre: string;
  message: string;
  payload: Prisma.JsonValue;
  acteurId: number | null;
  creeeLe: string;
  destinataires: number[];
}

export const SELECTION_MESSAGE = {
  id: true,
  type: true,
  action: true,
  categorie: true,
  ressourceType: true,
  ressourceId: true,
  cliquable: true,
  niveau: true,
  titre: true,
  message: true,
  payload: true,
  acteurId: true,
  creeeLe: true,
  destinataires: { select: { utilisateurId: true } },
} as const;

/**
 * Relais de l'outbox : publie sur RabbitMQ les notifications dont
 * `publiee_le` est nul. Deux déclencheurs : le chemin rapide, appelé par les
 * cas d'usage après leur COMMIT, et un minuteur de secours qui reprend ce que
 * le chemin rapide a manqué (broker absent, arrêt du processus…).
 *
 * `FOR UPDATE SKIP LOCKED` réserve les lignes : plusieurs instances de l'API
 * peuvent relayer en parallèle sans publier deux fois la même ligne. Une
 * publication suivie d'un arrêt avant l'UPDATE produit un doublon, que le
 * consommateur écarte par `id` (livraison « au moins une fois »).
 */
@Injectable()
export class NotificationRelaisService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NotificationRelaisService.name);
  private minuteur?: NodeJS.Timeout;
  private enCours?: Promise<void>;
  private relancer = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly publisher: EventPublisher,
  ) {}

  /** Démarre le relais périodique de l'outbox (minuteur qui n'empêche pas l'arrêt du processus). */
  onModuleInit(): void {
    this.minuteur = setInterval(() => this.declencher(), env.NOTIFICATION_RELAIS_INTERVALLE_MS);
    this.minuteur.unref();
  }

  /** Arrête le relais périodique. */
  onModuleDestroy(): void {
    clearInterval(this.minuteur);
  }

  /** Chemin rapide : lance un tour sans attendre ; jamais d'exception. */
  declencher(): void {
    void this.relayer().catch((erreur: unknown) =>
      this.logger.error(
        'Relais des notifications interrompu',
        erreur instanceof Error ? erreur.stack : String(erreur),
      ),
    );
  }

  /**
   * Publie tout ce qui est en attente. Un appel pendant un tour en cours en
   * programme un autre à la suite, pour ne rien laisser derrière.
   */
  async relayer(): Promise<void> {
    if (this.enCours !== undefined) {
      this.relancer = true;
      return this.enCours;
    }
    this.enCours = (async () => {
      try {
        do {
          this.relancer = false;
          while ((await this.publierLot()) === TAILLE_LOT) {
            // lot plein : il en reste peut-être
          }
        } while (this.relancer);
      } finally {
        this.enCours = undefined;
      }
    })();
    return this.enCours;
  }

  /** Publie un lot ; renvoie le nombre de notifications publiées. */
  private publierLot(): Promise<number> {
    return this.prisma.$transaction(async (tx) => {
      const reservees = await tx.$queryRaw<{ id: bigint }[]>`
        SELECT id FROM notification.notifications
        WHERE publiee_le IS NULL
        ORDER BY id
        LIMIT ${TAILLE_LOT}
        FOR UPDATE SKIP LOCKED`;
      if (reservees.length === 0) return 0;

      const notifications = await tx.notification.findMany({
        where: { id: { in: reservees.map((r) => r.id) } },
        select: SELECTION_MESSAGE,
        orderBy: { id: 'asc' },
      });

      const publiees: bigint[] = [];
      for (const n of notifications) {
        try {
          await this.publisher.publier(ECHANGE_NOTIFICATIONS, versMessage(n), {
            messageId: n.id.toString(),
            type: n.type,
          });
          publiees.push(n.id);
        } catch (erreur) {
          // Broker indisponible : inutile d'insister sur le reste du lot.
          await tx.notification.update({
            where: { id: n.id },
            data: { tentatives: { increment: 1 } },
          });
          this.logger.warn(
            `Publication de la notification ${n.id} reportée : ${erreur instanceof Error ? erreur.message : String(erreur)}`,
          );
          break;
        }
      }

      if (publiees.length > 0) {
        await tx.notification.updateMany({
          where: { id: { in: publiees } },
          data: { publieeLe: new Date() },
        });
      }
      // Un lot interrompu ne doit pas relancer la boucle tout de suite.
      return publiees.length === notifications.length ? publiees.length : 0;
    });
  }
}

type NotificationSelectionnee = Prisma.NotificationGetPayload<{ select: typeof SELECTION_MESSAGE }>;

/** Convertit une notification de l'outbox en message publié sur le broker. */
export function versMessage(n: NotificationSelectionnee): MessageNotification {
  return {
    id: n.id.toString(),
    type: n.type,
    action: n.action,
    categorie: n.categorie,
    ressourceType: n.ressourceType,
    ressourceId: n.ressourceId,
    cliquable: n.cliquable,
    niveau: n.niveau,
    titre: n.titre,
    message: n.message,
    payload: n.payload,
    acteurId: n.acteurId,
    creeeLe: n.creeeLe.toISOString(),
    destinataires: n.destinataires.map((d) => d.utilisateurId),
  };
}
