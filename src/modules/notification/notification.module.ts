import { Global, Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { NotificationContextService } from './notification-context.service.js';
import { NotificationInterceptor } from './notification.interceptor.js';
import { NotificationService } from './notification.service.js';

/**
 * Production des notifications : contexte de requête, service d'écriture et
 * intercepteur global. Le contexte est global pour que les services métier
 * puissent cibler des destinataires sans importer ce module.
 */
@Global()
@Module({
  providers: [
    NotificationContextService,
    NotificationService,
    { provide: APP_INTERCEPTOR, useClass: NotificationInterceptor },
  ],
  exports: [NotificationContextService, NotificationService],
})
export class NotificationModule {}
