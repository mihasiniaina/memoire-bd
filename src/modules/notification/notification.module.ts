import { Global, Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { NotificationLectureService } from './notification-lecture.service.js';
import { NotificationRelaisService } from './notification-relais.service.js';
import { NotificationController } from './notification.controller.js';
import { NotificationService } from './notification.service.js';

/**
 * Notifications côté API : écriture dans la transaction du cas d'usage,
 * relais de l'outbox vers RabbitMQ, et routes REST de lecture. Global pour
 * que les cas d'usage de tous les modules puissent notifier.
 */
@Global()
@Module({
  imports: [AuthModule],
  controllers: [NotificationController],
  providers: [NotificationService, NotificationRelaisService, NotificationLectureService],
  exports: [NotificationService],
})
export class NotificationModule {}
