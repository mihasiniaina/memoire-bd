import { Global, Module } from '@nestjs/common';
import { ClsModule } from 'nestjs-cls';
import { AuditActorMiddleware } from './audit-actor.middleware.js';
import { AuditContextService } from './audit-context.service.js';

/**
 * Contexte de requête (nestjs-cls) et acteur d'audit. Le middleware CLS est
 * monté globalement, avant tout middleware applicatif.
 */
@Global()
@Module({
  imports: [ClsModule.forRoot({ global: true, middleware: { mount: true } })],
  providers: [AuditContextService, AuditActorMiddleware],
  exports: [AuditContextService, AuditActorMiddleware],
})
export class AuditModule {}
