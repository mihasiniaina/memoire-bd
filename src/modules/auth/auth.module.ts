import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { PrismaModule } from '../../infrastructure/prisma/prisma.module.js';
import { PermissionsGuard } from '../securite/authorization/permissions.guard.js';
import { SecuriteCoreModule } from '../securite/securite-core.module.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { TokenCipherService } from './crypto/token-cipher.service.js';
import { CsrfGuard } from './guards/csrf.guard.js';
import { MutationAuthGuard } from './guards/mutation-auth.guard.js';
import { SessionAuthGuard } from './guards/session-auth.guard.js';
import { KeycloakAdminService } from './keycloak/keycloak-admin.service.js';
import { KeycloakOidcService } from './keycloak/keycloak-oidc.service.js';
import { TokenVerifierService } from './keycloak/token-verifier.service.js';
import { TokenAuthMiddleware } from './middlewares/token-auth.middleware.js';
import { SessionService } from './session/session.service.js';

@Module({
  imports: [PrismaModule, SecuriteCoreModule],
  controllers: [AuthController],
  providers: [
    KeycloakOidcService,
    KeycloakAdminService,
    TokenVerifierService,
    TokenCipherService,
    SessionService,
    AuthService,
    SessionAuthGuard,
    CsrfGuard,
    PermissionsGuard,
    TokenAuthMiddleware,
    // Guards globaux, dans cet ordre : session (verrou par défaut, sauf
    // @RoutePublique), CSRF des mutations, puis permissions (@RequiertPermissions).
    { provide: APP_GUARD, useExisting: SessionAuthGuard },
    { provide: APP_GUARD, useClass: MutationAuthGuard },
    { provide: APP_GUARD, useExisting: PermissionsGuard },
  ],
  exports: [
    TokenAuthMiddleware,
    KeycloakAdminService,
    TokenVerifierService,
    TokenCipherService,
    SessionService,
    AuthService,
    SessionAuthGuard,
    CsrfGuard,
    PermissionsGuard,
  ],
})
export class AuthModule {}
