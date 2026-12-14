import {
  MiddlewareConsumer,
  Module,
  NestModule,
  RequestMethod,
} from '@nestjs/common';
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
  ],
  exports: [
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
export class AuthModule implements NestModule {
  /** Authentifie chaque requête portant un cookie de session (routes publiques incluses). */
  configure(consumer: MiddlewareConsumer): void {
    consumer
      .apply(TokenAuthMiddleware)
      .forRoutes({ path: '{*chemin}', method: RequestMethod.ALL });
  }
}
