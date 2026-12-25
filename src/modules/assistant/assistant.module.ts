import { Module } from '@nestjs/common';
import { AuditModule } from '../../infrastructure/audit/audit.module.js';
import { PrismaModule } from '../../infrastructure/prisma/prisma.module.js';
import { AttestationModule } from '../attestation/attestation.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { BeneficiaryModule } from '../beneficiary/beneficiary.module.js';
import { JournalModule } from '../journal/journal.module.js';
import { LieuModule } from '../location/location.module.js';
import { ProviderModule } from '../provider/provider.module.js';
import { StatistiquesModule } from '../statistiques/statistiques.module.js';
import { AssistantController } from './assistant.controller.js';
import { GeminiAdapter } from './modele/gemini.adapter.js';
import { ModeleLangage } from './modele/modele.port.js';
import { OutilsConsultation } from './outils/consultation.outils.js';
import { ActionsService } from './services/actions.service.js';
import { ComplementsService } from './services/complements.service.js';
import { ConversationService } from './services/conversation.service.js';
import { ElementsService } from './services/elements.service.js';
import { ExecuteurOutilsService, OUTILS } from './services/executeur-outils.service.js';

/** Assistant : traduit une conversation en appels aux cas d'usage existants. */
@Module({
  imports: [
    AuditModule, PrismaModule, AuthModule, AttestationModule, BeneficiaryModule, JournalModule,
    LieuModule, ProviderModule, StatistiquesModule,
  ],
  controllers: [AssistantController],
  providers: [
    { provide: ModeleLangage, useClass: GeminiAdapter },
    OutilsConsultation,
    {
      provide: OUTILS,
      inject: [OutilsConsultation],
      useFactory: (lecture: OutilsConsultation) => lecture.outils,
    },
    ExecuteurOutilsService,
    ActionsService,
    ConversationService,
    ComplementsService,
    ElementsService,
  ],
})
export class AssistantModule {}
