import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { SaveProviderCategoryUseCase } from './use-cases/provider-category.save.js';
import { UpdateProviderCategoryUseCase } from './use-cases/provider-category.update.js';
import { ReadProviderCategoryUseCase } from './use-cases/provider-category.read.js';
import {
  CreateProviderCategoryDto,
  UpdateProviderCategoryDto,
} from './dtos/provider-category.dto.js';
import { ApiCreatedResponse, ApiOkResponse } from '@nestjs/swagger';
import { ProviderCategoryResponseDto } from './dtos/provider-category-response.dto.js';
import { ActionMetier } from '../../infrastructure/journalisation/action-metier.decorator.js';
import { Notifier } from '../notification/notifier.decorator.js';
import { RequiertPermissions } from '../securite/authorization/require-permissions.decorator.js';
import { PERMISSIONS } from '../securite/permissions/permission-codes.js';
import { ApiIfMatch, VersionAttendue } from '../../common/concurrence/version.js';

/** Référentiel des catégories de prestataire : lecture ouverte aux utilisateurs connectés, écriture protégée. */
@Controller('provider-categories')
export class ProviderCategoryController {
  constructor(
    private readonly saveProviderCategoryUseCase: SaveProviderCategoryUseCase,
    private readonly updateProviderCategoryUseCase: UpdateProviderCategoryUseCase,
    private readonly readProviderCategoryUseCase: ReadProviderCategoryUseCase,
  ) {}

  /** Crée une catégorie de prestataire. */
  @Post()

  @RequiertPermissions(PERMISSIONS.categories.creer)
  @Notifier('CATEGORIE_PRESTATAIRE_CREE')
  @ActionMetier('Création d’une catégorie de prestataire')
  @ApiCreatedResponse({ type: ProviderCategoryResponseDto })
  async create(
    @Body() body: CreateProviderCategoryDto,
  ): Promise<ProviderCategoryResponseDto> {
    return this.saveProviderCategoryUseCase.execute(body);
  }

  /** Liste les catégories de prestataire par nom. */
  @Get()
  @ApiOkResponse({ type: ProviderCategoryResponseDto, isArray: true })
  async findAll(): Promise<ProviderCategoryResponseDto[]> {
    return this.readProviderCategoryUseCase.findAll();
  }

  /** Renomme une catégorie de prestataire. */
  @ApiIfMatch()
  @Patch(':id')

  @RequiertPermissions(PERMISSIONS.categories.modifier)
  @Notifier('CATEGORIE_PRESTATAIRE_MODIFIE')
  @ActionMetier('Modification d’une catégorie de prestataire')
  @ApiOkResponse({ type: ProviderCategoryResponseDto })
  async update(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: UpdateProviderCategoryDto,
    @VersionAttendue() version?: Date,
  ): Promise<ProviderCategoryResponseDto> {
    return this.updateProviderCategoryUseCase.updatePartial(id, body, version);
  }
}
