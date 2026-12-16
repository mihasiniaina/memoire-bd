import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { connect, type ChannelModel, type ConfirmChannel } from 'amqplib';
import { env } from '../../common/settings/env.validator.js';
import { ECHANGE_NOTIFICATIONS, EventPublisher } from './event-publisher.js';

/**
 * Publication RabbitMQ sur un canal à confirmations. La connexion est ouverte
 * à la première publication et rouverte après une coupure : l'application
 * démarre même si le broker est absent, le relais de l'outbox republiera.
 */
@Injectable()
export class RabbitMqPublisher extends EventPublisher implements OnModuleDestroy {
  private readonly logger = new Logger(RabbitMqPublisher.name);
  private connexion?: ChannelModel;
  private canal?: Promise<ConfirmChannel>;

  async publier(
    echange: string,
    message: unknown,
    options: { messageId: string; type: string },
  ): Promise<void> {
    const canal = await this.canalOuvert();
    canal.publish(echange, '', Buffer.from(JSON.stringify(message)), {
      persistent: true,
      contentType: 'application/json',
      messageId: options.messageId,
      type: options.type,
      timestamp: Math.floor(Date.now() / 1000),
    });
    await canal.waitForConfirms();
  }

  private canalOuvert(): Promise<ConfirmChannel> {
    this.canal ??= this.ouvrir().catch((erreur: unknown) => {
      this.canal = undefined;
      throw erreur;
    });
    return this.canal;
  }

  private async ouvrir(): Promise<ConfirmChannel> {
    const connexion = await connect(env.RABBITMQ_URL);
    const oublier = () => {
      this.connexion = undefined;
      this.canal = undefined;
    };
    connexion.on('close', oublier);
    connexion.on('error', (e: Error) => this.logger.warn(`Connexion RabbitMQ : ${e.message}`));
    const canal = await connexion.createConfirmChannel();
    canal.on('close', oublier);
    canal.on('error', (e: Error) => this.logger.warn(`Canal RabbitMQ : ${e.message}`));
    await canal.assertExchange(ECHANGE_NOTIFICATIONS, 'fanout', { durable: true });
    this.connexion = connexion;
    this.logger.log('Connecté à RabbitMQ');
    return canal;
  }

  async onModuleDestroy(): Promise<void> {
    await this.connexion?.close().catch(() => undefined);
  }
}
