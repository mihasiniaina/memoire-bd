import { Global, Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { ClsModule } from 'nestjs-cls';
import { AuditActorMiddleware } from './audit-actor.middleware.js';
import { AuditContextService } from './audit-context.service.js';
import { ActionMetierInterceptor } from '../journalisation/action-metier.interceptor.js';

/**
 * Contexte de requête (nestjs-cls) : acteur d'audit et libellé d'action du journal. Le middleware CLS est
 * monté globalement, avant tout middleware applicatif.
 */
@Global()
@Module({
  imports: [ClsModule.forRoot({ global: true, middleware: { mount: true } })],
  providers: [
    AuditContextService,
    AuditActorMiddleware,
    { provide: APP_INTERCEPTOR, useClass: ActionMetierInterceptor },
  ],
  exports: [AuditContextService, AuditActorMiddleware],
})
export class AuditModule {}
