import { Global, Module } from '@nestjs/common';
import { NotificationRelaisService } from './notification-relais.service.js';
import { NotificationService } from './notification.service.js';

/**
 * Production des notifications : écriture dans la transaction du cas
 * d'usage, puis relais de l'outbox vers RabbitMQ. Global pour que les cas
 * d'usage de tous les modules puissent notifier.
 */
@Global()
@Module({
  providers: [NotificationService, NotificationRelaisService],
  exports: [NotificationService],
})
export class NotificationModule {}
