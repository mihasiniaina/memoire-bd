import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import { connect, type ChannelModel, type ConsumeMessage } from 'amqplib';
import { env } from '../../common/settings/env.validator.js';
import { ECHANGE_NOTIFICATIONS } from '../../infrastructure/messaging/event-publisher.js';
import type { MessageNotification } from '../notification/notification-relais.service.js';
import { DiffuseurService } from './diffuseur.service.js';

const DELAI_RECONNEXION_MAX_MS = 30_000;

/**
 * Consommateur de l'échange `notifications`. Chaque instance du service
 * temps réel déclare sa propre file exclusive, liée à l'échange fanout : toutes
 * les instances reçoivent chaque message et le poussent à leurs propres
 * clients connectés. La file disparaît avec l'instance.
 */
@Injectable()
export class NotificationConsumerService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(NotificationConsumerService.name);
  private connexion?: ChannelModel;
  private arret = false;
  private delai = 1000;

  constructor(private readonly diffuseur: DiffuseurService) {}

  /** Démarre la consommation au lancement de l'application, sans bloquer le démarrage. */
  onApplicationBootstrap(): void {
    void this.demarrer();
  }

  /** Arrête les reconnexions et ferme la connexion RabbitMQ. */
  async onApplicationShutdown(): Promise<void> {
    this.arret = true;
    await this.connexion?.close().catch(() => undefined);
  }

  /**
   * Se connecte à RabbitMQ et consomme l'échange des notifications via une file
   * exclusive propre à l'instance ; en cas d'échec, planifie une reconnexion.
   */
  private async demarrer(): Promise<void> {
    if (this.arret) return;
    try {
      const connexion = await connect(env.RABBITMQ_URL);
      this.connexion = connexion;
      connexion.on('error', (e: Error) => this.logger.warn(`Connexion RabbitMQ : ${e.message}`));
      connexion.on('close', () => {
        this.connexion = undefined;
        this.planifierReconnexion();
      });

      const canal = await connexion.createChannel();
      await canal.assertExchange(ECHANGE_NOTIFICATIONS, 'fanout', { durable: true });
      const { queue } = await canal.assertQueue('', { exclusive: true, autoDelete: true });
      await canal.bindQueue(queue, ECHANGE_NOTIFICATIONS, '');
      await canal.prefetch(50);
      await canal.consume(queue, (m) => m && this.traiter(m, () => canal.ack(m)));

      this.delai = 1000;
      this.logger.log(`À l'écoute de « ${ECHANGE_NOTIFICATIONS} » (file ${queue})`);
    } catch (erreur) {
      this.logger.warn(
        `RabbitMQ indisponible : ${erreur instanceof Error ? erreur.message : String(erreur)}`,
      );
      this.planifierReconnexion();
    }
  }

  /** Planifie une reconnexion avec un délai qui double à chaque échec, jusqu'à un maximum. */
  private planifierReconnexion(): void {
    if (this.arret) return;
    const delai = this.delai;
    this.delai = Math.min(this.delai * 2, DELAI_RECONNEXION_MAX_MS);
    setTimeout(() => void this.demarrer(), delai).unref();
  }

  /** Un message illisible est acquitté et ignoré : le renvoyer ne le corrigerait pas. */
  traiter(message: ConsumeMessage, acquitter: () => void): void {
    try {
      this.diffuseur.pousser(JSON.parse(message.content.toString()) as MessageNotification);
    } catch (erreur) {
      this.logger.error(
        `Message ${message.properties.messageId ?? '?'} ignoré : ${erreur instanceof Error ? erreur.message : String(erreur)}`,
      );
    } finally {
      acquitter();
    }
  }
}
