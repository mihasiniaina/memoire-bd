import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Delete,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { SaveProviderCategoryUseCase } from './use-cases/provider-category.save.js';
import { UpdateProviderCategoryUseCase } from './use-cases/provider-category.update.js';
import { ReadProviderCategoryUseCase } from './use-cases/provider-category.read.js';
import {
  CreateProviderCategoryDto,
  UpdateProviderCategoryDto,
} from './dtos/provider-category.dto.js';
import { ProviderTreeDeletionUseCase } from '../provider/use-cases/provider-tree.delete.js';
import {
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
} from '@nestjs/swagger';
import { ProviderCategoryResponseDto } from './dtos/provider-category-response.dto.js';
import { ActionMetier } from '../../infrastructure/journalisation/action-metier.decorator.js';

@Controller('provider-categories')
export class ProviderCategoryController {
  constructor(
    private readonly saveProviderCategoryUseCase: SaveProviderCategoryUseCase,
    private readonly updateProviderCategoryUseCase: UpdateProviderCategoryUseCase,
    private readonly readProviderCategoryUseCase: ReadProviderCategoryUseCase,
    private readonly deletionUseCase: ProviderTreeDeletionUseCase,
  ) {}

  @Delete(':id')
  @ActionMetier('Demande de suppression d’une catégorie de prestataire')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'Demande de suppression enregistrée.' })
  async requestDeletion(@Param('id', ParseIntPipe) id: number): Promise<void> {
    await this.deletionUseCase.request('categoriePrestataire', id);
  }

  @Post(':id/deletion-validation')
  @ActionMetier('Validation de la suppression d’une catégorie de prestataire')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'Suppression validée.' })
  async validateDeletion(@Param('id', ParseIntPipe) id: number): Promise<void> {
    await this.deletionUseCase.validate('categoriePrestataire', id);
  }

  @Post(':id/deletion-rejection')
  @ActionMetier('Refus de la suppression d’une catégorie de prestataire')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'Demande de suppression rejetée.' })
  async rejectDeletion(@Param('id', ParseIntPipe) id: number): Promise<void> {
    await this.deletionUseCase.reject('categoriePrestataire', id);
  }

  @Post()
  @ActionMetier('Création d’une catégorie de prestataire')
  @ApiCreatedResponse({ type: ProviderCategoryResponseDto })
  async create(
    @Body() body: CreateProviderCategoryDto,
  ): Promise<ProviderCategoryResponseDto> {
    return this.saveProviderCategoryUseCase.execute(body);
  }

  @Get()
  @ApiOkResponse({ type: ProviderCategoryResponseDto, isArray: true })
  async findAll(): Promise<ProviderCategoryResponseDto[]> {
    return this.readProviderCategoryUseCase.findAll();
  }

  @Get('deletion-requests')
  @ApiOkResponse({ type: ProviderCategoryResponseDto, isArray: true })
  async findDeletionRequests(): Promise<ProviderCategoryResponseDto[]> {
    return this.readProviderCategoryUseCase.findDeletionRequests();
  }

  @Patch(':id')
  @ActionMetier('Modification d’une catégorie de prestataire')
  @ApiOkResponse({ type: ProviderCategoryResponseDto })
  async update(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: UpdateProviderCategoryDto,
  ): Promise<ProviderCategoryResponseDto> {
    return this.updateProviderCategoryUseCase.updatePartial(id, body);
  }
}
