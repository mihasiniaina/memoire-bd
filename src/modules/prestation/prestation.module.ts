import { Module } from '@nestjs/common';
import { PrismaModule } from '../../infrastructure/prisma/prisma.module.js';
import { PrestationController } from './prestation.controller.js';
import { PrestationRepository } from './repositories/prestation.repository.js';
import { ReadPrestationUseCase } from './use-cases/prestation.read.js';
import { SavePrestationUseCase } from './use-cases/prestation.save.js';
import { UpdatePrestationUseCase } from './use-cases/prestation.update.js';

@Module({
  imports: [PrismaModule],
  controllers: [PrestationController],
  providers: [
    PrestationRepository,
    SavePrestationUseCase,
    UpdatePrestationUseCase,
    ReadPrestationUseCase,
  ],
  exports: [PrestationRepository, SavePrestationUseCase, UpdatePrestationUseCase, ReadPrestationUseCase],
})
export class PrestationModule {}
