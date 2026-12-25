import { Module } from '@nestjs/common';
import { PrismaModule } from '../../infrastructure/prisma/prisma.module.js';
import { StatistiquesService } from './statistiques.service.js';
import { StatistiquesRepository } from './repositories/statistiques.repository.js';
import { StatistiquesController } from './statistiques.controller.js';

/** Statistiques des attestations (lecture seule). */
@Module({
  imports: [PrismaModule],
  controllers: [StatistiquesController],
  providers: [StatistiquesRepository, StatistiquesService],
  exports: [StatistiquesRepository, StatistiquesService],
})
export class StatistiquesModule {}
