import { Body, Controller, Get, Param, ParseIntPipe, Patch, Post } from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse } from '@nestjs/swagger';
import { ApiIfMatch, VersionAttendue } from '../../common/concurrence/version.js';
import { ActionMetier } from '../../infrastructure/journalisation/action-metier.decorator.js';
import { Notifier } from '../notification/notifier.decorator.js';
import { RequiertPermissions } from '../securite/authorization/require-permissions.decorator.js';
import { PERMISSIONS } from '../securite/permissions/permission-codes.js';
import { PrestationResponseDto } from './dtos/prestation-response.dto.js';
import { CreatePrestationDto, UpdatePrestationDto } from './dtos/prestation.dto.js';
import { ReadPrestationUseCase } from './use-cases/prestation.read.js';
import { SavePrestationUseCase } from './use-cases/prestation.save.js';
import { UpdatePrestationUseCase } from './use-cases/prestation.update.js';

/** Référentiel des prestations : lecture ouverte aux utilisateurs connectés, écriture protégée. */
@Controller('prestations')
export class PrestationController {
  constructor(
    private readonly savePrestationUseCase: SavePrestationUseCase,
    private readonly updatePrestationUseCase: UpdatePrestationUseCase,
    private readonly readPrestationUseCase: ReadPrestationUseCase,
  ) {}

  /** Crée une prestation. */
  @Post()
  @RequiertPermissions(PERMISSIONS.prestations.creer)
  @Notifier('PRESTATION_CREE')
  @ActionMetier('Création d’une prestation')
  @ApiCreatedResponse({ type: PrestationResponseDto })
  async create(@Body() body: CreatePrestationDto): Promise<PrestationResponseDto> {
    return this.savePrestationUseCase.execute(body);
  }

  /** Liste les prestations par nom. */
  @Get()
  @ApiOkResponse({ type: PrestationResponseDto, isArray: true })
  async findAll(): Promise<PrestationResponseDto[]> {
    return this.readPrestationUseCase.findAll();
  }

  /** Renomme une prestation. */
  @ApiIfMatch()
  @Patch(':id')
  @RequiertPermissions(PERMISSIONS.prestations.modifier)
  @Notifier('PRESTATION_MODIFIE')
  @ActionMetier('Modification d’une prestation')
  @ApiOkResponse({ type: PrestationResponseDto })
  async update(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: UpdatePrestationDto,
    @VersionAttendue() version?: Date,
  ): Promise<PrestationResponseDto> {
    return this.updatePrestationUseCase.updatePartial(id, body, version);
  }
}
