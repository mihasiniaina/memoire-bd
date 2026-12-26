import { Module } from '@nestjs/common';
import { PrismaModule } from '../../infrastructure/prisma/prisma.module.js';
import { StorageModule } from '../../infrastructure/storage/storage.module.js';
import { AgentModule } from '../agent/agent.module.js';
import { BeneficiaryModule } from '../beneficiary/beneficiary.module.js';
import { LieuModule } from '../location/location.module.js';
import { OrganizationalStructureModule } from '../organizational-structure/organizational-structure.module.js';
import { ProviderModule } from '../provider/provider.module.js';
import { AttestationController } from './attestation.controller.js';
import { AttestationRepository } from './repositories/attestation.repository.js';
import { MotifRefusRepository } from './repositories/motif-refus.repository.js';
import { AttestationPdfService } from './services/attesatation-pdf.service.js';
import { ReadAttestationUseCase } from './use-cases/attestation.read.js';
import { ReviewAttestationUseCase } from './use-cases/attestation.review.js';
import { UseAttestationUseCase } from './use-cases/attestation.use.js';
import { SaveAttestationUseCase } from './use-cases/attestation.save.js';
import { UpdateAttestationUseCase } from './use-cases/attestation.update.js';
import { PreviewAttestation } from './use-cases/attestation.preview.js';
import { DownloadAttestationUseCase } from './use-cases/attestation.download.js';

@Module({
  imports: [
    BeneficiaryModule,
    ProviderModule,
    AgentModule,
    OrganizationalStructureModule,
    LieuModule,
    StorageModule,
    PrismaModule,
  ],
  controllers: [AttestationController],
  providers: [
    AttestationRepository,
    MotifRefusRepository,
    AttestationPdfService,
    SaveAttestationUseCase,
    ReadAttestationUseCase,
    ReviewAttestationUseCase,
    UseAttestationUseCase,
    UpdateAttestationUseCase,
    PreviewAttestation,
    DownloadAttestationUseCase,
  ],
  exports: [
    AttestationRepository,
    SaveAttestationUseCase,
    ReadAttestationUseCase,
    ReviewAttestationUseCase,
    UseAttestationUseCase,
    UpdateAttestationUseCase,
  ],
})
export class AttestationModule {}
