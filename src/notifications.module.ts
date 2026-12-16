import {
  MiddlewareConsumer,
  Module,
  NestModule,
  RequestMethod,
} from '@nestjs/common';
import { AuditModule } from './infrastructure/audit/audit.module.js';
import { AuditActorMiddleware } from './infrastructure/audit/audit-actor.middleware.js';
import { TokenAuthMiddleware } from './modules/auth/middlewares/token-auth.middleware.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { NotificationTempsReelModule } from './modules/notification-temps-reel/notification-temps-reel.module.js';

/**
 * Application autonome du service temps réel : authentification par la
 * session (même base, même cookie) et flux SSE, sans les modules métier.
 */
@Module({
  imports: [AuditModule, AuthModule, NotificationTempsReelModule],
})
export class NotificationsAppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer
      .apply(TokenAuthMiddleware, AuditActorMiddleware)
      .forRoutes({ path: '{*chemin}', method: RequestMethod.ALL });
  }
}
