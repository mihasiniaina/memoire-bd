import {
  MiddlewareConsumer,
  Module,
  NestModule,
  RequestMethod,
} from '@nestjs/common';
import { AuditActorMiddleware } from './infrastructure/audit/audit-actor.middleware.js';
import { AuditModule } from './infrastructure/audit/audit.module.js';
import { TokenAuthMiddleware } from './modules/auth/middlewares/token-auth.middleware.js';
import { PrismaModule } from './infrastructure/prisma/prisma.module.js';
import { StorageModule } from './infrastructure/storage/storage.module.js';
import { AgentCategoryModule } from './modules/agent-category/agent-category.module.js';
import { AgentFamilyModule } from './modules/agent-family/agent-family.module.js';
import { AgentModule } from './modules/agent/agent.module.js';
import { AttestationModule } from './modules/attestation/attestation.module.js';
import { BeneficiaryModule } from './modules/beneficiary/beneficiary.module.js';
import { LieuModule } from './modules/location/location.module.js';
import { OrganizationalStructureModule } from './modules/organizational-structure/organizational-structure.module.js';
import { PersonneModule } from './modules/personne/personne.module.js';
import { PrestationModule } from './modules/prestation/prestation.module.js';
import { ProviderCategoryModule } from './modules/provider-category/provider-category.module.js';
import { ProviderModule } from './modules/provider/provider.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { JournalModule } from './modules/journal/journal.module.js';
import { StatistiquesModule } from './modules/statistiques/statistiques.module.js';
import { SuppressionModule } from './modules/suppression/suppression.module.js';
import { SecuriteModule } from './modules/securite/securite.module.js';
import { MessagingModule } from './infrastructure/messaging/messaging.module.js';
import { NotificationTempsReelModule } from './modules/notification-temps-reel/notification-temps-reel.module.js';
import { env } from './common/settings/env.validator.js';
import { NotificationModule } from './modules/notification/notification.module.js';
import { AssistantModule } from './modules/assistant/assistant.module.js';
import { UtilisateurModule } from './modules/utilisateur/utilisateur.module.js';

@Module({
  imports: [
    AuditModule,
    PrismaModule,
    StorageModule,
    AgentCategoryModule,
    AgentFamilyModule,
    AgentModule,
    AttestationModule,
    BeneficiaryModule,
    LieuModule,
    OrganizationalStructureModule,
    PersonneModule,
    PrestationModule,
    ProviderCategoryModule,
    ProviderModule,
    AuthModule,
    JournalModule,
    StatistiquesModule,
    SuppressionModule,
    SecuriteModule,
    UtilisateurModule,
    MessagingModule,
    NotificationModule,
    ...(env.ASSISTANT_ACTIF ? [AssistantModule] : []),
    ...(env.NOTIFICATION_TEMPS_REEL_INTEGRE ? [NotificationTempsReelModule] : []),
  ],
})
export class AppModule implements NestModule {
  /**
   * Chaîne explicite et ordonnée (le middleware CLS global est monté avant) :
   * 1. TokenAuthMiddleware vérifie/rafraîchit les jetons et renseigne req.auth ;
   * 2. AuditActorMiddleware place l'utilisateur dans le contexte CLS.
   * Déclarée ici pour ne pas dépendre de l'ordre d'enregistrement des modules.
   */
  configure(consumer: MiddlewareConsumer): void {
    consumer
      .apply(TokenAuthMiddleware, AuditActorMiddleware)
      .forRoutes({ path: '{*chemin}', method: RequestMethod.ALL });
  }
}
