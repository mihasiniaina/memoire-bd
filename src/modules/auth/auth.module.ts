import { Module } from '@nestjs/common';
import { PrismaModule } from '../../infrastructure/prisma/prisma.module.js';
import { PermissionsGuard } from '../securite/authorization/permissions.guard.js';
import { SecuriteCoreModule } from '../securite/securite-core.module.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { TokenCipherService } from './crypto/token-cipher.service.js';
import { CsrfGuard } from './guards/csrf.guard.js';
import { SessionAuthGuard } from './guards/session-auth.guard.js';
import { KeycloakAdminService } from './keycloak/keycloak-admin.service.js';
import { KeycloakOidcService } from './keycloak/keycloak-oidc.service.js';
import { SessionService } from './session/session.service.js';

@Module({
  imports: [PrismaModule, SecuriteCoreModule],
  controllers: [AuthController],
  providers: [
    KeycloakOidcService,
    KeycloakAdminService,
    TokenCipherService,
    SessionService,
    AuthService,
    SessionAuthGuard,
    CsrfGuard,
    PermissionsGuard,
  ],
  exports: [
    KeycloakAdminService,
    TokenCipherService,
    SessionService,
    AuthService,
    SessionAuthGuard,
    CsrfGuard,
    PermissionsGuard,
  ],
})
export class AuthModule {}
