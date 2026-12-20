import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { SaveAgentCategoryUseCase } from './use-cases/agent-category.save.js';
import { UpdateAgentCategoryUseCase } from './use-cases/agent-category.update.js';
import { ReadAgentCategoryUseCase } from './use-cases/agent-category.read.js';
import {
  CreateAgentCategoryDto,
  UpdateAgentCategoryDto,
} from './dtos/agent-category.dto.js';
import { ApiCreatedResponse, ApiOkResponse } from '@nestjs/swagger';
import { AgentCategoryResponseDto } from './dtos/agent-category-response.dto.js';
import { ActionMetier } from '../../infrastructure/journalisation/action-metier.decorator.js';
import { Notifier } from '../notification/notifier.decorator.js';
import { RequiertPermissions } from '../securite/authorization/require-permissions.decorator.js';
import { PERMISSIONS } from '../securite/permissions/permission-codes.js';

@Controller('agent-categories')
export class AgentCategoryController {
  constructor(
    private readonly saveAgentCategoryUseCase: SaveAgentCategoryUseCase,
    private readonly updateAgentCategoryUseCase: UpdateAgentCategoryUseCase,
    private readonly readAgentCategoryUseCase: ReadAgentCategoryUseCase,
  ) {}

  @Post()

  @RequiertPermissions(PERMISSIONS.categories.creer)
  @Notifier('CATEGORIE_AGENT_CREE')
  @ActionMetier('Création d’une catégorie d’agent')
  @ApiCreatedResponse({ type: AgentCategoryResponseDto })
  async create(
    @Body() body: CreateAgentCategoryDto,
  ): Promise<AgentCategoryResponseDto> {
    return this.saveAgentCategoryUseCase.execute(body);
  }

  @Get()
  @ApiOkResponse({ type: AgentCategoryResponseDto, isArray: true })
  async findAll(): Promise<AgentCategoryResponseDto[]> {
    return this.readAgentCategoryUseCase.findAll();
  }

  @Get(':id')
  @ApiOkResponse({ type: AgentCategoryResponseDto })
  async findById(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<AgentCategoryResponseDto> {
    return this.readAgentCategoryUseCase.findById(id);
  }

  @Patch(':id')

  @RequiertPermissions(PERMISSIONS.categories.modifier)
  @Notifier('CATEGORIE_AGENT_MODIFIE')
  @ActionMetier('Modification d’une catégorie d’agent')
  @ApiOkResponse({ type: AgentCategoryResponseDto })
  async update(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: UpdateAgentCategoryDto,
  ): Promise<AgentCategoryResponseDto> {
    return this.updateAgentCategoryUseCase.updatePartial(id, body);
  }
}
