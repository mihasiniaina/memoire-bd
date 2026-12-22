import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { ImageUploadInterceptor } from '../../common/interceptors/image-upload.interceptor.js';
import { createImageFilePipe } from '../../common/pipes/image-file.pipe.js';
import { FileStorageService } from '../../infrastructure/storage/file-storage.service.js';
import {
  ConjointInputDto,
  EnfantInputDto,
  UpdatePartialFamilleAgentDto,
  AgentFamilyCreateMultipartDto,
  AgentFamilySocialCardMultipartDto,
} from './dtos/famille-agent.dto.js';
import { SaveConjointUseCase } from './use-cases/conjoint.save.js';
import { SaveEnfantUseCase } from './use-cases/enfant.save.js';
import { UpdateConjointUseCase } from './use-cases/conjoint.update.js';
import { UpdateEnfantUseCase } from './use-cases/enfant.update.js';
import { ReadFamilleUseCase } from './use-cases/famille.read.js';
import {
  ApiBody,
  ApiConsumes,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
} from '@nestjs/swagger';
import { StreamableFile } from '@nestjs/common';
import { ApiProduces } from '@nestjs/swagger';
import { GetFamilleCardUseCase } from './use-cases/agent-family.get-card.js';
import { AgentFamilyResponseDto } from './dtos/agent-family-response.dto.js';
import { ActionMetier } from '../../infrastructure/journalisation/action-metier.decorator.js';
import { Notifier } from '../notification/notifier.decorator.js';
import { RequiertPermissions } from '../securite/authorization/require-permissions.decorator.js';
import { PERMISSIONS } from '../securite/permissions/permission-codes.js';
import { ApiIfMatch, VersionAttendue } from '../../common/concurrence/version.js';

/** Gestion de la famille des agents (conjoints et enfants) et de leurs cartes sociales. */
@Controller('agent-families')
@RequiertPermissions(PERMISSIONS.famillesAgents.lire)
export class AgentFamilyController {
  constructor(
    private readonly saveConjointUseCase: SaveConjointUseCase,
    private readonly saveEnfantUseCase: SaveEnfantUseCase,
    private readonly updateConjointUseCase: UpdateConjointUseCase,
    private readonly updateEnfantUseCase: UpdateEnfantUseCase,
    private readonly readFamilleUseCase: ReadFamilleUseCase,
    private readonly fileStorage: FileStorageService,
    private readonly getFamilleCardUseCase: GetFamilleCardUseCase,
  ) {}

  /**
   * Crée un conjoint (personne, membre de famille et bénéficiaire) avec sa carte sociale.
   * L'image est supprimée si la création échoue.
   */
  @Post('spouses')

  @RequiertPermissions(PERMISSIONS.famillesAgents.creer)
  @Notifier('FAMILLE_AGENT_CREE')
  @ActionMetier('Ajout d’un conjoint')
  @HttpCode(HttpStatus.CREATED)
  @ApiCreatedResponse({ description: 'Conjoint créé.' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({ type: AgentFamilyCreateMultipartDto })
  @UseInterceptors(ImageUploadInterceptor('image'))
  async createSpouse(
    @Body() dto: ConjointInputDto,
    @UploadedFile(createImageFilePipe()) image: Express.Multer.File,
  ): Promise<void> {
    const carteSocialePath = await this.fileStorage.saveImage(
      image,
      'carteSociale',
    );
    const { agentMatricule, nom, prenom, dateNaissance, sexe } = dto;

    try {
      await this.saveConjointUseCase.execute({
        agentMatricule,
        carteSocialePath,
        personne: { nom, prenom, dateNaissance, sexe },
      });
    } catch (error) {
      await this.fileStorage.deleteImage(carteSocialePath);
      throw error;
    }
  }

  /** Modifie l'identité d'un conjoint. */
  @Patch('spouses/:id')

  @RequiertPermissions(PERMISSIONS.famillesAgents.modifier)
  @Notifier('FAMILLE_AGENT_MODIFIE')
  @ActionMetier('Modification d’un conjoint')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'Conjoint mis à jour.' })
  @ApiIfMatch()
  async updateSpouse(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdatePartialFamilleAgentDto,
    @VersionAttendue() version?: Date,
  ): Promise<void> {
    const { nom, prenom, dateNaissance, sexe } = dto;
    await this.updateConjointUseCase.updatePartial(
      id,
      { personne: { nom, prenom, dateNaissance, sexe } },
      version,
    );
  }

  /** Remplace la carte sociale d'un conjoint ; la nouvelle image est supprimée en cas d'échec. */
  @Patch('spouses/:id/card')

  @RequiertPermissions(PERMISSIONS.famillesAgents.modifier)
  @Notifier('FAMILLE_AGENT_MODIFIE')
  @ActionMetier('Mise à jour de la carte sociale d’un conjoint')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'Carte sociale mise à jour.' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({ type: AgentFamilySocialCardMultipartDto })
  @UseInterceptors(ImageUploadInterceptor('image'))
  async updateSpouseCard(
    @Param('id', ParseIntPipe) id: number,
    @UploadedFile(createImageFilePipe()) image: Express.Multer.File,
  ): Promise<void> {
    const newCardPath = await this.fileStorage.saveImage(image, 'carteSociale');

    try {
      await this.updateConjointUseCase.updateCarteSociale(id, newCardPath);
    } catch (error) {
      await this.fileStorage.deleteImage(newCardPath);
      throw error;
    }
  }

  /**
   * Crée un enfant (personne, membre de famille et bénéficiaire) avec sa carte sociale.
   * L'image est supprimée si la création échoue.
   */
  @Post('children')

  @RequiertPermissions(PERMISSIONS.famillesAgents.creer)
  @Notifier('FAMILLE_AGENT_CREE')
  @ActionMetier('Ajout d’un enfant')
  @HttpCode(HttpStatus.CREATED)
  @ApiCreatedResponse({ description: 'Enfant créé.' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({ type: AgentFamilyCreateMultipartDto })
  @UseInterceptors(ImageUploadInterceptor('image'))
  async createChild(
    @Body() dto: EnfantInputDto,
    @UploadedFile(createImageFilePipe()) image: Express.Multer.File,
  ): Promise<void> {
    const carteSocialePath = await this.fileStorage.saveImage(
      image,
      'carteSociale',
    );
    const { agentMatricule, nom, prenom, dateNaissance, sexe } = dto;

    try {
      await this.saveEnfantUseCase.execute({
        agentMatricule,
        carteSocialePath,
        personne: { nom, prenom, dateNaissance, sexe },
      });
    } catch (error) {
      await this.fileStorage.deleteImage(carteSocialePath);
      throw error;
    }
  }

  /** Modifie l'identité d'un enfant. */
  @Patch('children/:id')

  @RequiertPermissions(PERMISSIONS.famillesAgents.modifier)
  @Notifier('FAMILLE_AGENT_MODIFIE')
  @ActionMetier('Modification d’un enfant')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'Enfant mis à jour.' })
  @ApiIfMatch()
  async updateChild(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdatePartialFamilleAgentDto,
    @VersionAttendue() version?: Date,
  ): Promise<void> {
    const { nom, prenom, dateNaissance, sexe } = dto;
    await this.updateEnfantUseCase.updatePartial(
      id,
      { personne: { nom, prenom, dateNaissance, sexe } },
      version,
    );
  }

  /** Remplace la carte sociale d'un enfant ; la nouvelle image est supprimée en cas d'échec. */
  @Patch('children/:id/card')

  @RequiertPermissions(PERMISSIONS.famillesAgents.modifier)
  @Notifier('FAMILLE_AGENT_MODIFIE')
  @ActionMetier('Mise à jour de la carte sociale d’un enfant')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'Carte sociale mise à jour.' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({ type: AgentFamilySocialCardMultipartDto })
  @UseInterceptors(ImageUploadInterceptor('image'))
  async updateChildCard(
    @Param('id', ParseIntPipe) id: number,
    @UploadedFile(createImageFilePipe()) image: Express.Multer.File,
  ): Promise<void> {
    const newCardPath = await this.fileStorage.saveImage(image, 'carteSociale');

    try {
      await this.updateEnfantUseCase.updateCarteSociale(id, newCardPath);
    } catch (error) {
      await this.fileStorage.deleteImage(newCardPath);
      throw error;
    }
  }

  /** Liste les membres de la famille d'un agent. */
  @Get('agents/:matricule')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: AgentFamilyResponseDto, isArray: true })
  async findByAgentMatricule(
    @Param('matricule', ParseIntPipe) matricule: number,
  ): Promise<AgentFamilyResponseDto[]> {
    return this.readFamilleUseCase.findByMatricule(matricule);
  }

  /** Diffuse l'image de la carte sociale d'un membre de la famille. */
  @Get('family-members/:id/card')
  @HttpCode(HttpStatus.OK)
  @ApiProduces('image/png', 'image/jpeg', 'image/webp')
  @ApiOkResponse({
    description: 'Carte sociale diffusée en tant que fichier image.',
    schema: { type: 'string', format: 'binary' },
  })
  async getFamilyMemberCard(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<StreamableFile> {
    const { stream, mimeType, fileName } =
      await this.getFamilleCardUseCase.execute(id);

    return new StreamableFile(stream, {
      type: mimeType,
      disposition: `inline; filename="${fileName}"`,
    });
  }
}
