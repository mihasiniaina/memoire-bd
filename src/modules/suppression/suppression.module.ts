import { Module } from '@nestjs/common';
import { PrismaModule } from '../../infrastructure/prisma/prisma.module.js';
import { DemandeSuppressionService } from './demande-suppression.service.js';

/** Demandes de suppression logique : arbre, demande, décision. */
@Module({
  imports: [PrismaModule],
  providers: [DemandeSuppressionService],
  exports: [DemandeSuppressionService],
})
export class SuppressionModule {}
