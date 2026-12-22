import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { SaveLieuUseCase } from './use-cases/location.save.js';
import { UpdateLieuUseCase } from './use-cases/location.update.js';
import { ReadLieuUseCase } from './use-cases/location.read.js';
import { CreateLieuDto, UpdateLieuDto } from './dtos/location.dto.js';
import { ApiCreatedResponse, ApiOkResponse } from '@nestjs/swagger';
import { LocationResponseDto } from './dtos/location-response.dto.js';
import { ActionMetier } from '../../infrastructure/journalisation/action-metier.decorator.js';
import { Notifier } from '../notification/notifier.decorator.js';
import { RequiertPermissions } from '../securite/authorization/require-permissions.decorator.js';
import { PERMISSIONS } from '../securite/permissions/permission-codes.js';
import { ApiIfMatch, VersionAttendue } from '../../common/concurrence/version.js';

/** Référentiel des lieux : lecture ouverte aux utilisateurs connectés, écriture protégée. */
@Controller('locations')
export class LieuController {
  constructor(
    private readonly saveLieuUseCase: SaveLieuUseCase,
    private readonly updateLieuUseCase: UpdateLieuUseCase,
    private readonly readLieuUseCase: ReadLieuUseCase,
  ) {}

  /** Crée un lieu. */
  @Post()

  @RequiertPermissions(PERMISSIONS.lieux.creer)
  @Notifier('LIEU_CREE')
  @ActionMetier('Création d’un lieu')
  @ApiCreatedResponse({ type: LocationResponseDto })
  async create(@Body() body: CreateLieuDto): Promise<LocationResponseDto> {
    return this.saveLieuUseCase.execute(body);
  }

  /** Liste les lieux par nom. */
  @Get()
  @ApiOkResponse({ type: LocationResponseDto, isArray: true })
  async findAll(): Promise<LocationResponseDto[]> {
    return this.readLieuUseCase.findAll();
  }

  /** Renomme un lieu. */
  @Patch(':id')

  @RequiertPermissions(PERMISSIONS.lieux.modifier)
  @Notifier('LIEU_MODIFIE')
  @ActionMetier('Modification d’un lieu')
  @ApiOkResponse({ type: LocationResponseDto })
  @ApiIfMatch()
  async update(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: UpdateLieuDto,
    @VersionAttendue() version?: Date,
  ): Promise<LocationResponseDto> {
    return this.updateLieuUseCase.updatePartial(id, body, version);
  }
}
