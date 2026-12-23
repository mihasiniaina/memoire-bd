import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { CreateAgenceUseCase } from './use-cases/agence.save.js';
import { UpdateAgenceUseCase } from './use-cases/agence.update.js';
import { ReadAllAgencesUseCase } from './use-cases/agence.read.js';
import { CreateDirectionUseCase } from './use-cases/direction.save.js';
import { UpdateDirectionUseCase } from './use-cases/direction.update.js';
import { ReadAllDirectionsUseCase } from './use-cases/direction.read.js';
import { CreateServiceUseCase } from './use-cases/service.save.js';
import { UpdateServiceUseCase } from './use-cases/service.update.js';
import { ReadServiceUseCase } from './use-cases/service.read.js';
import { CreateAgenceDto, UpdateAgenceDto } from './dtos/agence.dto.js';
import {
  CreateDirectionDto,
  UpdateDirectionDto,
} from './dtos/direction.dto.js';
import {
  CreateServiceDto,
  UpdateServiceCodeDirectionDto,
  UpdateServiceNomDto,
} from './dtos/service.dto.js';
import {
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
} from '@nestjs/swagger';
import {
  AgenceResponseDto,
  DirectionAvecServicesResponseDto,
  ServiceResponseDto,
} from './dtos/structure-response.dto.js';
import { ActionMetier } from '../../infrastructure/journalisation/action-metier.decorator.js';
import { Notifier } from '../notification/notifier.decorator.js';
import { RequiertPermissions } from '../securite/authorization/require-permissions.decorator.js';
import { PERMISSIONS } from '../securite/permissions/permission-codes.js';
import { ApiIfMatch, VersionAttendue } from '../../common/concurrence/version.js';

/** Référentiel de la structure organisationnelle : agences, directions et services. */
@Controller('organizational-structures')
export class StructureOrganisationnelleController {
  constructor(
    private readonly createAgenceUseCase: CreateAgenceUseCase,
    private readonly updateAgenceUseCase: UpdateAgenceUseCase,
    private readonly readAllAgencesUseCase: ReadAllAgencesUseCase,
    private readonly createDirectionUseCase: CreateDirectionUseCase,
    private readonly updateDirectionUseCase: UpdateDirectionUseCase,
    private readonly readAllDirectionsUseCase: ReadAllDirectionsUseCase,
    private readonly createServiceUseCase: CreateServiceUseCase,
    private readonly updateServiceUseCase: UpdateServiceUseCase,
    private readonly readServiceUseCase: ReadServiceUseCase,
  ) {}

  /** Crée une agence et sa structure organisationnelle. */
  @Post('agencies')

  @RequiertPermissions(PERMISSIONS.structures.creer)
  @Notifier('STRUCTURE_CREE')
  @ActionMetier('Création d’une agence')
  @HttpCode(HttpStatus.CREATED)
  @ApiCreatedResponse({ type: AgenceResponseDto, description: 'Agence créée.' })
  async createAgency(@Body() dto: CreateAgenceDto): Promise<AgenceResponseDto> {
    // D17 : renvoyer l'élément créé (avec sa version), comme les autres créations.
    await this.createAgenceUseCase.execute(dto);
    return this.readAllAgencesUseCase.findById(dto.codeAgence);
  }

  /** Liste les agences. */
  @Get('agencies')
  @ApiOkResponse({ type: AgenceResponseDto, isArray: true })
  async findAllAgencies(): Promise<AgenceResponseDto[]> {
    return this.readAllAgencesUseCase.findAll();
  }

  /** Renvoie une agence par son code. */
  @Get('agencies/:code-agence')
  @ApiOkResponse({ type: AgenceResponseDto })
  @ApiNotFoundResponse({ description: 'Agence introuvable.' })
  async findAgency(
    @Param('code') codeAgence: string,
  ): Promise<AgenceResponseDto> {
    return this.readAllAgencesUseCase.findById(codeAgence);
  }

  /** Renomme une agence. */
  @Patch('agencies/:code-agence')

  @RequiertPermissions(PERMISSIONS.structures.modifier)
  @Notifier('STRUCTURE_MODIFIE')
  @ActionMetier('Modification d’une agence')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'Agence mise à jour.' })
  @ApiIfMatch()
  async updateAgence(
    @Param('code-agence') codeAgence: string,
    @Body() dto: UpdateAgenceDto,
    @VersionAttendue() version?: Date,
  ): Promise<void> {
    await this.updateAgenceUseCase.execute({
      codeAgence,
      nomAgence: dto.nomAgence,
    }, version);
  }

  /** Crée une direction et sa structure organisationnelle. */
  @Post('directions')

  @RequiertPermissions(PERMISSIONS.structures.creer)
  @Notifier('STRUCTURE_CREE')
  @ActionMetier('Création d’une direction')
  @HttpCode(HttpStatus.CREATED)
  @ApiCreatedResponse({ type: DirectionAvecServicesResponseDto, description: 'Direction créée.' })
  async createDirection(@Body() dto: CreateDirectionDto): Promise<DirectionAvecServicesResponseDto> {
    await this.createDirectionUseCase.execute(dto);
    return this.readAllDirectionsUseCase.findById(dto.codeDirection);
  }

  /** Liste les directions avec leurs services. */
  @Get('directions')
  @ApiOkResponse({ type: DirectionAvecServicesResponseDto, isArray: true })
  async findAllDirections(): Promise<DirectionAvecServicesResponseDto[]> {
    return this.readAllDirectionsUseCase.findAll();
  }

  /** Renvoie une direction avec ses services. */
  @Get('directions/:code-direction')
  @ApiOkResponse({ type: DirectionAvecServicesResponseDto })
  @ApiNotFoundResponse({ description: 'Direction introuvable.' })
  async findDirection(
    @Param('code') codeDirection: string,
  ): Promise<DirectionAvecServicesResponseDto> {
    return this.readAllDirectionsUseCase.findById(codeDirection);
  }

  /** Renomme une direction. */
  @Patch('directions/:code-direction')

  @RequiertPermissions(PERMISSIONS.structures.modifier)
  @Notifier('STRUCTURE_MODIFIE')
  @ActionMetier('Modification d’une direction')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'Direction mise à jour.' })
  @ApiIfMatch()
  async updateDirection(
    @Param('code-direction') codeDirection: string,
    @Body() dto: UpdateDirectionDto,
    @VersionAttendue() version?: Date,
  ): Promise<void> {
    await this.updateDirectionUseCase.execute({
      codeDirection,
      nomDirection: dto.nomDirection,
    }, version);
  }

  /** Liste les services d'une direction. */
  @Get('directions/:code-direction/services')
  @ApiOkResponse({ type: ServiceResponseDto, isArray: true })
  async findServicesByDirection(
    @Param('code-direction') codeDirection: string,
  ): Promise<ServiceResponseDto[]> {
    return this.readServiceUseCase.findByDirection({ codeDirection });
  }

  /** Crée un service dans une direction. */
  @Post('services')

  @RequiertPermissions(PERMISSIONS.structures.creer)
  @Notifier('STRUCTURE_CREE')
  @ActionMetier('Création d’un service')
  @HttpCode(HttpStatus.CREATED)
  @ApiCreatedResponse({ type: ServiceResponseDto, description: 'Service créé.' })
  async createService(@Body() dto: CreateServiceDto): Promise<ServiceResponseDto> {
    await this.createServiceUseCase.execute(dto);
    return this.readServiceUseCase.findById(dto.codeService);
  }

  /** Liste les services par direction puis par nom. */
  @Get('services')
  @ApiOkResponse({ type: ServiceResponseDto, isArray: true })
  async findAllServices(): Promise<ServiceResponseDto[]> {
    return this.readServiceUseCase.findAll();
  }

  /** Renvoie un service par son code. */
  @Get('services/:code-service')
  @ApiOkResponse({ type: ServiceResponseDto })
  @ApiNotFoundResponse({ description: 'Service introuvable.' })
  async findService(
    @Param('code') codeService: string,
  ): Promise<ServiceResponseDto> {
    return this.readServiceUseCase.findById(codeService);
  }

  /** Renomme un service. */
  @Patch('services/:code-service/name')

  @RequiertPermissions(PERMISSIONS.structures.modifier)
  @Notifier('STRUCTURE_MODIFIE')
  @ActionMetier('Renommage d’un service')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'Nom du service mis à jour.' })
  @ApiIfMatch()
  async updateServiceNom(
    @Param('code-service') codeService: string,
    @Body() dto: UpdateServiceNomDto,
    @VersionAttendue() version?: Date,
  ): Promise<void> {
    await this.updateServiceUseCase.updateNom({
      codeService,
      nomService: dto.nomService,
    }, version);
  }

  /** Rattache un service à une autre direction, ainsi que ses agents. */
  @Patch('services/:code-service/direction')

  @RequiertPermissions(PERMISSIONS.structures.modifier)
  @Notifier('STRUCTURE_MODIFIE')
  @ActionMetier('Rattachement d’un service à une direction')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'Direction du service mise à jour.' })
  @ApiIfMatch()
  async updateServiceCodeDirection(
    @Param('code-service') codeService: string,
    @Body() dto: UpdateServiceCodeDirectionDto,
    @VersionAttendue() version?: Date,
  ): Promise<void> {
    await this.updateServiceUseCase.updateCodeDirection({
      codeService,
      codeDirection: dto.codeDirection,
    }, version);
  }
}
