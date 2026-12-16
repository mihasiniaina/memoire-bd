import { Module } from '@nestjs/common';
import { PrismaModule } from '../../infrastructure/prisma/prisma.module.js';
import { StorageModule } from '../../infrastructure/storage/storage.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { DemandeSuppressionController } from './demande-suppression.controller.js';
import { DemandeSuppressionService } from './demande-suppression.service.js';

/** Demandes de suppression logique : arbre, demande, décision. */
@Module({
  imports: [PrismaModule, StorageModule, AuthModule],
  controllers: [DemandeSuppressionController],
  providers: [DemandeSuppressionService],
  exports: [DemandeSuppressionService],
})
export class SuppressionModule {}
