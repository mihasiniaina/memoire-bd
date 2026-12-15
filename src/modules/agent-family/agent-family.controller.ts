import {
  Body,
  BadRequestException,
  Controller,
  Get,
  Delete,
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
import { AgentFamilyDeletionUseCase } from './use-cases/agent-family.delete.js';
import type { AgentFamilyMemberType } from './types/agent-family-deletion.types.js';
import {
  AgentFamilyResponseDto,
  ConjointResponseDto,
  EnfantResponseDto,
} from './dtos/agent-family-response.dto.js';
import { ActionMetier } from '../../infrastructure/journalisation/action-metier.decorator.js';

@Controller('agent-families')
export class AgentFamilyController {
  constructor(
    private readonly saveConjointUseCase: SaveConjointUseCase,
    private readonly saveEnfantUseCase: SaveEnfantUseCase,
    private readonly updateConjointUseCase: UpdateConjointUseCase,
    private readonly updateEnfantUseCase: UpdateEnfantUseCase,
    private readonly readFamilleUseCase: ReadFamilleUseCase,
    private readonly fileStorage: FileStorageService,
    private readonly getFamilleCardUseCase: GetFamilleCardUseCase,
    private readonly deletionUseCase: AgentFamilyDeletionUseCase,
  ) {}

  private familyType(type: string): AgentFamilyMemberType {
    if (type === 'spouses') return 'conjoint';
    if (type === 'children') return 'enfant';
    throw new BadRequestException('Type must be spouses or children');
  }

  @Delete(':type/:id')
  @ActionMetier('Demande de suppression d’un membre de la famille')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'Demande de suppression enregistrée.' })
  async requestDeletion(
    @Param('type') type: string,
    @Param('id', ParseIntPipe) id: number,
  ): Promise<void> {
    await this.deletionUseCase.request(this.familyType(type), id);
  }

  @Post(':type/:id/deletion-validation')
  @ActionMetier('Validation de la suppression d’un membre de la famille')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'Suppression validée.' })
  async validateDeletion(
    @Param('type') type: string,
    @Param('id', ParseIntPipe) id: number,
  ): Promise<void> {
    await this.deletionUseCase.validate(this.familyType(type), id);
  }

  @Post(':type/:id/deletion-rejection')
  @ActionMetier('Refus de la suppression d’un membre de la famille')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'Demande de suppression rejetée.' })
  async rejectDeletion(
    @Param('type') type: string,
    @Param('id', ParseIntPipe) id: number,
  ): Promise<void> {
    await this.deletionUseCase.reject(this.familyType(type), id);
  }

  @Get('spouses/deletion-requests')
  @ApiOkResponse({ type: ConjointResponseDto, isArray: true })
  async findSpouseDeletionRequests(): Promise<ConjointResponseDto[]> {
    return this.deletionUseCase.readConjointRequests();
  }

  @Get('children/deletion-requests')
  @ApiOkResponse({ type: EnfantResponseDto, isArray: true })
  async findChildDeletionRequests(): Promise<EnfantResponseDto[]> {
    return this.deletionUseCase.readEnfantRequests();
  }

  @Post('spouses')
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

  @Patch('spouses/:id')
  @ActionMetier('Modification d’un conjoint')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'Conjoint mis à jour.' })
  async updateSpouse(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdatePartialFamilleAgentDto,
  ): Promise<void> {
    const { nom, prenom, dateNaissance, sexe } = dto;
    await this.updateConjointUseCase.updatePartial(id, {
      personne: { nom, prenom, dateNaissance, sexe },
    });
  }

  @Patch('spouses/:id/card')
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

  @Post('children')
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

  @Patch('children/:id')
  @ActionMetier('Modification d’un enfant')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'Enfant mis à jour.' })
  async updateChild(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdatePartialFamilleAgentDto,
  ): Promise<void> {
    const { nom, prenom, dateNaissance, sexe } = dto;
    await this.updateEnfantUseCase.updatePartial(id, {
      personne: { nom, prenom, dateNaissance, sexe },
    });
  }

  @Patch('children/:id/card')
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

  @Get('agents/:matricule')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: AgentFamilyResponseDto, isArray: true })
  async findByAgentMatricule(
    @Param('matricule', ParseIntPipe) matricule: number,
  ): Promise<AgentFamilyResponseDto[]> {
    return this.readFamilleUseCase.findByMatricule(matricule);
  }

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
