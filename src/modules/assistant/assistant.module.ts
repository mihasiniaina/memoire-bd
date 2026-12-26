import { Module } from '@nestjs/common';
import { AuditModule } from '../../infrastructure/audit/audit.module.js';
import { PrismaModule } from '../../infrastructure/prisma/prisma.module.js';
import { StorageModule } from '../../infrastructure/storage/storage.module.js';
import { AgentCategoryModule } from '../agent-category/agent-category.module.js';
import { AgentFamilyModule } from '../agent-family/agent-family.module.js';
import { AgentModule } from '../agent/agent.module.js';
import { AttestationModule } from '../attestation/attestation.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { BeneficiaryModule } from '../beneficiary/beneficiary.module.js';
import { JournalModule } from '../journal/journal.module.js';
import { LieuModule } from '../location/location.module.js';
import { OrganizationalStructureModule } from '../organizational-structure/organizational-structure.module.js';
import { PrestationModule } from '../prestation/prestation.module.js';
import { ProviderCategoryModule } from '../provider-category/provider-category.module.js';
import { ProviderModule } from '../provider/provider.module.js';
import { StatistiquesModule } from '../statistiques/statistiques.module.js';
import { AssistantController } from './assistant.controller.js';
import type { Outil } from './domain/outil.js';
import { GeminiAdapter } from './modele/gemini.adapter.js';
import { ModeleLangage } from './modele/modele.port.js';
import { OutilsAgents } from './outils/agents.outils.js';
import { OutilsAttestations } from './outils/attestations.outils.js';
import { OutilsConsultation } from './outils/consultation.outils.js';
import { OutilsPrestataires } from './outils/prestataires.outils.js';
import { OutilsReferentiels } from './outils/referentiels.outils.js';
import { ActionsService } from './services/actions.service.js';
import { ComplementsService } from './services/complements.service.js';
import { ConversationService } from './services/conversation.service.js';
import { ElementsService } from './services/elements.service.js';
import { ExecuteurOutilsService, OUTILS } from './services/executeur-outils.service.js';

/** Assistant : traduit une conversation en appels aux cas d'usage existants. */
@Module({
  imports: [
    AuditModule, PrismaModule, AuthModule, AgentCategoryModule, AgentFamilyModule, AgentModule, AttestationModule, BeneficiaryModule, JournalModule,
    LieuModule, OrganizationalStructureModule, PrestationModule, ProviderCategoryModule, ProviderModule, StatistiquesModule, StorageModule,
  ],
  controllers: [AssistantController],
  providers: [
    { provide: ModeleLangage, useClass: GeminiAdapter },
    OutilsConsultation,
    OutilsReferentiels,
    OutilsAttestations,
    OutilsPrestataires,
    OutilsAgents,
    {
      provide: OUTILS,
      inject: [OutilsConsultation, OutilsAttestations, OutilsPrestataires, OutilsAgents, OutilsReferentiels],
      useFactory: (...sources: { outils: readonly Outil[] }[]) => sources.flatMap(({ outils }) => outils),
    },
    ExecuteurOutilsService,
    ActionsService,
    ConversationService,
    ComplementsService,
    ElementsService,
  ],
})
export class AssistantModule {}
