import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Patch,
  UploadedFile,
  UseInterceptors,
  Param,
  ParseIntPipe,
  Get,
  Query,
  StreamableFile,
} from '@nestjs/common';
import { ImageUploadInterceptor } from '../../common/interceptors/image-upload.interceptor.js';
import { createImageFilePipe } from '../../common/pipes/image-file.pipe.js';
import { FileStorageService } from '../../infrastructure/storage/file-storage.service.js';
import {
  AgentInputDto,
  AgentUpdateDto,
  AgentSearchNameDto,
  AgentSearchFilterDto,
  AgentCreateMultipartDto,
  AgentCardMultipartDto,
} from './dtos/agent.dto.js';
import { SaveAgentUseCase } from './use-cases/agent.save.js';
import { UpdateAgentUseCase } from './use-cases/agent.update.js';
import { GetAgentCardUseCase } from './use-cases/agent.get-card.js';
import { RetireAgentUseCase } from './use-cases/agent.retire.js';
import type {
  AgentUpdatePartial,
  AgentUpdateProfCard,
} from './types/use-case.agent.types.js';
import { ReadAgentUseCase } from './use-cases/agent.read.js';
import {
  ApiBody,
  ApiConsumes,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiQuery,
} from '@nestjs/swagger';
import { ApiProduces } from '@nestjs/swagger';
import { BackOfficeFrontOffice } from './types/agent.enum.types.js';
import { AgentResponseDto } from './dtos/agent-response.dto.js';
import { ActionMetier } from '../../infrastructure/journalisation/action-metier.decorator.js';
import { Notifier } from '../notification/notifier.decorator.js';
import { RequiertPermissions } from '../securite/authorization/require-permissions.decorator.js';
import { PERMISSIONS } from '../securite/permissions/permission-codes.js';
import { ApiIfMatch, VersionAttendue } from '../../common/concurrence/version.js';

/** Gestion des agents ; la lecture exige `agents.lire`. */
@Controller('agents')
@RequiertPermissions(PERMISSIONS.agents.lire)
export class AgentController {
  constructor(
    private readonly saveAgentUseCase: SaveAgentUseCase,
    private readonly fileStorage: FileStorageService,
    private readonly updateAgentUseCase: UpdateAgentUseCase,
    private readonly readAgentUseCase: ReadAgentUseCase,
    private readonly getAgentCardUseCase: GetAgentCardUseCase,
    private readonly retireAgentUseCase: RetireAgentUseCase,
  ) {}

  /**
   * Crée un agent (personne, agent et bénéficiaire) avec sa carte professionnelle.
   * L'image est enregistrée d'abord, puis supprimée si la création échoue.
   *
   * @param dto - Données de l'agent.
   * @param image - Carte professionnelle (image obligatoire).
   */
  @Post()

  @RequiertPermissions(PERMISSIONS.agents.creer)
  @Notifier('AGENT_CREE')
  @ActionMetier('Création d’un agent')
  @HttpCode(HttpStatus.CREATED)
  @ApiCreatedResponse({ description: 'Agent créé.' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({ type: AgentCreateMultipartDto })
  @UseInterceptors(ImageUploadInterceptor('image'))
  async create(
    @Body() dto: AgentInputDto,
    @UploadedFile(createImageFilePipe()) image: Express.Multer.File,
  ): Promise<void> {
    const carteProfessionnellePath = await this.fileStorage.saveImage(
      image,
      'carteProfessionnelle',
    );

    try {
      await this.saveAgentUseCase.execute({ ...dto, carteProfessionnellePath });
    } catch (error) {
      await this.fileStorage.deleteImage(carteProfessionnellePath);
      throw error;
    }
  }

  /**
   * Modifie partiellement un agent et sa personne.
   *
   * @param matricule - Matricule de l'agent.
   * @param dto - Champs à modifier.
   */
  @Patch(':matricule')

  @RequiertPermissions(PERMISSIONS.agents.modifier)
  @Notifier('AGENT_MODIFIE')
  @ActionMetier('Modification d’un agent')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'Agent mis à jour.' })
  @ApiIfMatch()
  async update(
    @Param('matricule', ParseIntPipe) matricule: number,
    @Body() dto: AgentUpdateDto,
    @VersionAttendue() version?: Date,
  ): Promise<void> {
    const inputUseCase: AgentUpdatePartial = {
      ...dto,
      matricule,
    };

    await this.updateAgentUseCase.updatePartial(inputUseCase, version);
  }

  /** Met l'agent à la retraite : le détache de sa structure, de son service et de sa fonction. */
  @Patch(':matricule/retire')

  @RequiertPermissions(PERMISSIONS.agents.modifier)
  @Notifier('AGENT_MODIFIE')
  @ActionMetier('Mise à la retraite d’un agent')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'Agent retiré.' })
  async retire(
    @Param('matricule', ParseIntPipe) matricule: number,
  ): Promise<void> {
    await this.retireAgentUseCase.retireAgent(matricule);
  }

  /**
   * Remplace la carte professionnelle ; l'ancienne image est supprimée après succès,
   * la nouvelle est supprimée en cas d'échec.
   *
   * @param matricule - Matricule de l'agent.
   * @param image - Nouvelle carte professionnelle.
   */
  @Patch(':matricule/card')

  @RequiertPermissions(PERMISSIONS.agents.modifier)
  @Notifier('AGENT_MODIFIE')
  @ActionMetier('Mise à jour de la carte professionnelle d’un agent')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'Carte professionnelle mise à jour.' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({ type: AgentCardMultipartDto })
  @UseInterceptors(ImageUploadInterceptor('image'))
  async updateProfessionalCard(
    @Param('matricule', ParseIntPipe) matricule: number,
    @UploadedFile(createImageFilePipe()) image: Express.Multer.File,
  ): Promise<void> {
    const carteProfessionnellePath = await this.fileStorage.saveImage(
      image,
      'carteProfessionnelle',
    );
    const inputUseCase: AgentUpdateProfCard = {
      matricule,
      carteProfessionnellePath,
    };

    try {
      await this.updateAgentUseCase.updateProfessionalCard(inputUseCase);
    } catch (error) {
      await this.fileStorage.deleteImage(carteProfessionnellePath);
      throw error;
    }
  }

  /** Liste tous les agents avec leur personne, triés par nom puis prénom. */
  @Get()
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: AgentResponseDto, isArray: true })
  async findAll(): Promise<AgentResponseDto[]> {
    return await this.readAgentUseCase.findAll();
  }

  /**
   * Filtre les agents par catégorie (retraite, agence, direction), par agence
   * ou par direction et service. Sans filtre, renvoie tous les agents.
   */
  @Get('search')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: AgentResponseDto, isArray: true })
  @ApiQuery({
    name: 'backOfficeFrontOffice',
    required: false,
    enum: BackOfficeFrontOffice,
  })
  @ApiQuery({ name: 'codeDirection', required: false, type: String })
  @ApiQuery({ name: 'codeService', required: false, type: String })
  @ApiQuery({ name: 'codeAgence', required: false, type: String })
  async search(
    @Query() filter: AgentSearchFilterDto,
  ): Promise<AgentResponseDto[]> {
    return await this.readAgentUseCase.findByFilter(filter);
  }

  /** Recherche les agents dont le nom contient la valeur (insensible à la casse). */
  @Get('search/last-name')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: AgentResponseDto, isArray: true })
  @ApiQuery({
    name: 'value',
    required: true,
    type: String,
    description: 'Nom à rechercher',
  })
  async findByLastName(
    @Query() query: AgentSearchNameDto,
  ): Promise<AgentResponseDto[]> {
    return await this.readAgentUseCase.findByLastName(query.value);
  }

  /** Recherche les agents dont le prénom contient la valeur (insensible à la casse). */
  @Get('search/first-name')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: AgentResponseDto, isArray: true })
  @ApiQuery({
    name: 'value',
    required: true,
    type: String,
    description: 'Prénom à rechercher',
  })
  async findByFirstName(
    @Query() query: AgentSearchNameDto,
  ): Promise<AgentResponseDto[]> {
    return await this.readAgentUseCase.findByFirstName(query.value);
  }

  /** Renvoie un agent par son matricule. */
  @Get(':matricule')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: AgentResponseDto })
  async findByMatricule(
    @Param('matricule', ParseIntPipe) matricule: number,
  ): Promise<AgentResponseDto> {
    return await this.readAgentUseCase.findByMatricule(matricule);
  }

  /** Diffuse l'image de la carte professionnelle de l'agent. */
  @Get(':matricule/card')
  @HttpCode(HttpStatus.OK)
  @ApiProduces('image/png', 'image/jpeg', 'image/webp')
  @ApiOkResponse({
    description: 'Carte professionnelle diffusée en tant que fichier image.',
    schema: { type: 'string', format: 'binary' },
  })
  async getProfessionalCard(
    @Param('matricule', ParseIntPipe) matricule: number,
  ): Promise<StreamableFile> {
    const { stream, mimeType, fileName } =
      await this.getAgentCardUseCase.execute(matricule);

    return new StreamableFile(stream, {
      type: mimeType,
      disposition: `inline; filename="${fileName}"`,
    });
  }
}
