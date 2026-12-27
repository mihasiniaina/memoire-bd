import { Global, Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { PrismaModule } from '../../infrastructure/prisma/prisma.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { NotificationPurgeService } from './notification-purge.service.js';
import { NotificationLectureService } from './notification-lecture.service.js';
import { NotificationRelaisService } from './notification-relais.service.js';
import { NotificationController } from './notification.controller.js';
import { NotificationService } from './notification.service.js';

/**
 * Notifications côté API : écriture dans la transaction du cas d'usage,
 * relais de l'outbox vers RabbitMQ, routes REST de lecture et purge
 * quotidienne (3 h 30). Global pour
 * que les cas d'usage de tous les modules puissent notifier.
 */
@Global()
@Module({
  imports: [PrismaModule, AuthModule, ScheduleModule.forRoot()],
  controllers: [NotificationController],
  providers: [
    NotificationService,
    NotificationRelaisService,
    NotificationLectureService,
    NotificationPurgeService,
  ],
  exports: [NotificationService, NotificationLectureService],
})
export class NotificationModule {}
