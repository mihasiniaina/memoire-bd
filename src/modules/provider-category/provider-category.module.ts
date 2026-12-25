import { Module } from '@nestjs/common';
import { PrismaModule } from '../../infrastructure/prisma/prisma.module.js';
import { ProviderModule } from '../provider/provider.module.js';
import { ProviderCategoryController } from './provider-category.controller.js';
import { ProviderCategoryRepository } from './repositories/provider-category.repository.js';
import { SaveProviderCategoryUseCase } from './use-cases/provider-category.save.js';
import { UpdateProviderCategoryUseCase } from './use-cases/provider-category.update.js';
import { ReadProviderCategoryUseCase } from './use-cases/provider-category.read.js';

@Module({
  imports: [PrismaModule, ProviderModule],
  controllers: [ProviderCategoryController],
  providers: [
    ProviderCategoryRepository,
    SaveProviderCategoryUseCase,
    UpdateProviderCategoryUseCase,
    ReadProviderCategoryUseCase,
  ],
  exports: [
    ProviderCategoryRepository, SaveProviderCategoryUseCase, UpdateProviderCategoryUseCase, ReadProviderCategoryUseCase,
  ],
})
export class ProviderCategoryModule {}
