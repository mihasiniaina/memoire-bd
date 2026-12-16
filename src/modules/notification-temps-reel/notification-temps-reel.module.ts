import { Module } from '@nestjs/common';
import { PrismaModule } from '../../infrastructure/prisma/prisma.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { DiffuseurService } from './diffuseur.service.js';
import { FluxNotificationsController } from './flux-notifications.controller.js';
import { FluxNotificationsService } from './flux-notifications.service.js';
import { NotificationConsumerService } from './notification-consumer.service.js';

/**
 * Service temps réel : consomme l'échange `notifications` et pousse aux
 * navigateurs par SSE. Il ne communique avec l'API que par RabbitMQ (et lit
 * la base pour le rattrapage) : il tourne dans l'API en développement, ou seul
 * via `main-notifications.ts`, en autant d'instances que nécessaire.
 */
@Module({
  imports: [PrismaModule, AuthModule],
  controllers: [FluxNotificationsController],
  providers: [DiffuseurService, FluxNotificationsService, NotificationConsumerService],
})
export class NotificationTempsReelModule {}
