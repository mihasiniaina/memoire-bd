import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
  HttpCode,
  HttpStatus,
  BadRequestException,
  ForbiddenException,
  StreamableFile,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import {
  ApiBody,
  ApiConsumes,
  ApiCreatedResponse,
  ApiExtraModels,
  ApiOkResponse,
  ApiQuery,
  ApiProduces,
  getSchemaPath,
} from '@nestjs/swagger';
import { FileStorageService } from '../../infrastructure/storage/file-storage.service.js';
import {
  PDF_MIME_TYPE,
  STORAGE_SETTINGS,
} from '../../common/settings/storage.settings.js';
import { SaveProviderUseCase } from './use-cases/provider.save.js';
import { UpdateProviderUseCase } from './use-cases/provider.update.js';
import { ReadProviderUseCase } from './use-cases/provider.read.js';
import { CreateProviderDto, UpdateProviderDto } from './dtos/provider.dto.js';
import { UpdateProviderConventionUseCase } from './use-cases/provider-convention.update.js';
import { ProviderResponseDto } from './dtos/provider-response.dto.js';
import { ActionMetier } from '../../infrastructure/journalisation/action-metier.decorator.js';
import { Notifier } from '../notification/notifier.decorator.js';
import { RequiertPermissions } from '../securite/authorization/require-permissions.decorator.js';
import { PERMISSIONS } from '../securite/permissions/permission-codes.js';
import { AuthCourante } from '../auth/decorators/auth-courante.decorator.js';
import type { AuthContext } from '../auth/auth.types.js';
import { ApiIfMatch, VersionAttendue } from '../../common/concurrence/version.js';

/**
 * Ajouter une prestation depuis la fiche d'un prestataire demande le même droit
 * que depuis le référentiel.
 *
 * @throws ForbiddenException sans `prestations.creer`.
 */
function exigerDroitNouvellesPrestations(noms: string[] | undefined, auth: AuthContext): void {
  if (!noms?.length || auth.utilisateur.permissions.includes(PERMISSIONS.prestations.creer)) return;
  throw new ForbiddenException(`Permissions insuffisantes: ${PERMISSIONS.prestations.creer}.`);
}

/** Gestion des prestataires et de leur convention PDF ; la lecture exige `prestataires.lire`. */
@Controller('providers')
@RequiertPermissions(PERMISSIONS.prestataires.lire)
@ApiExtraModels(CreateProviderDto)
export class ProviderController {
  constructor(
    private readonly saveProviderUseCase: SaveProviderUseCase,
    private readonly updateProviderUseCase: UpdateProviderUseCase,
    private readonly readProviderUseCase: ReadProviderUseCase,
    private readonly fileStorage: FileStorageService,
    private readonly updateProviderConventionUseCase: UpdateProviderConventionUseCase,
  ) {}

  /**
   * Crée un prestataire avec sa convention PDF (obligatoire). Le PDF est enregistré
   * d'abord, puis supprimé si la création échoue.
   *
   * @param body - Données du prestataire.
   * @param file - Convention au format PDF.
   * @throws BadRequestException si le PDF est absent ou d'un autre type.
   */
  @Post()

  @RequiertPermissions(PERMISSIONS.prestataires.creer)
  @Notifier('PRESTATAIRE_CREE')
  @ActionMetier('Création d’un prestataire')
  @HttpCode(HttpStatus.CREATED)
  @ApiCreatedResponse({ type: ProviderResponseDto })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      allOf: [
        { $ref: getSchemaPath(CreateProviderDto) },
        {
          type: 'object',
          required: ['convention'],
          properties: {
            convention: { type: 'string', format: 'binary' },
          },
        },
      ],
    },
  })
  @UseInterceptors(
    FileInterceptor('convention', {
      storage: memoryStorage(),
      limits: { fileSize: STORAGE_SETTINGS.maxPdfSize },
      fileFilter: (_req, file, callback) =>
        file.mimetype === PDF_MIME_TYPE
          ? callback(null, true)
          : callback(
              new BadRequestException('La convention doit être un fichier PDF.'),
              false,
            ),
    }),
  )
  async create(
    @Body() body: CreateProviderDto,
    @AuthCourante() auth: AuthContext,
    @UploadedFile() file?: Express.Multer.File,
  ): Promise<ProviderResponseDto> {
    exigerDroitNouvellesPrestations(body.nouvellesPrestations, auth);
    if (!file) {
      throw new BadRequestException('Le PDF de la convention est obligatoire.');
    }
    let path: string | undefined;
    try {
      path = await this.fileStorage.savePdf(file, 'convention');
      return await this.saveProviderUseCase.execute(body, path);
    } catch (error) {
      if (path) await this.fileStorage.deletePdf(path);
      throw error;
    }
  }

  /** Liste les prestataires par nom. */
  @Get()
  @ApiOkResponse({ type: ProviderResponseDto, isArray: true })
  async findAll(): Promise<ProviderResponseDto[]> {
    return this.readProviderUseCase.findAll();
  }

  /**
   * Filtre les prestataires par lieu et par catégorie.
   *
   * @param lieuID - Identifiant du lieu (facultatif).
   * @param categorieID - Identifiant de la catégorie (facultatif).
   * @param nom - Partie du nom, sans tenir compte de la casse (facultatif).
   */
  @Get('search')
  @ApiQuery({ name: 'lieuID', required: false, type: Number })
  @ApiQuery({ name: 'categorieID', required: false, type: Number })
  @ApiQuery({ name: 'nom', required: false, type: String })
  @ApiOkResponse({ type: ProviderResponseDto, isArray: true })
  async search(
    @Query('lieuID', new ParseIntPipe({ optional: true })) lieuID?: number,
    @Query('categorieID', new ParseIntPipe({ optional: true }))
    categorieID?: number,
    @Query('nom') nom?: string,
  ): Promise<ProviderResponseDto[]> {
    // PR4 : le nom était ignoré en silence.
    return this.readProviderUseCase.findByFilter({ lieuID, categorieID, nom: nom?.trim() || undefined });
  }

  /** Diffuse la convention PDF du prestataire. */
  @Get(':id/convention')
  @ApiProduces('application/pdf')
  @ApiOkResponse({
    description: 'Convention PDF diffusée en ligne.',
    schema: { type: 'string', format: 'binary' },
  })
  async getConvention(
    @Param('id', ParseIntPipe) idProvider: number,
  ): Promise<StreamableFile> {
    const { buffer, fileName } =
      await this.readProviderUseCase.findConvention(idProvider);
    return new StreamableFile(buffer, {
      type: PDF_MIME_TYPE,
      disposition: `inline; filename="${fileName}"`,
    });
  }

  /** Modifie les champs fournis d'un prestataire. */
  @Patch(':id')

  @RequiertPermissions(PERMISSIONS.prestataires.modifier)
  @Notifier('PRESTATAIRE_MODIFIE')
  @ActionMetier('Modification d’un prestataire')
  @ApiOkResponse({ type: ProviderResponseDto })
  @ApiIfMatch()
  async update(
    @Param('id', ParseIntPipe) idProvider: number,
    @Body() body: UpdateProviderDto,
    @AuthCourante() auth: AuthContext,
    @VersionAttendue() version?: Date,
  ): Promise<ProviderResponseDto> {
    exigerDroitNouvellesPrestations(body.nouvellesPrestations, auth);
    return this.updateProviderUseCase.updatePartial(idProvider, body, version);
  }

  /**
   * Remplace la convention PDF ; l'ancienne est supprimée après succès, la nouvelle
   * en cas d'échec.
   *
   * @throws BadRequestException si le PDF est absent ou d'un autre type.
   */
  @Patch(':id/convention')

  @RequiertPermissions(PERMISSIONS.prestataires.modifier)
  @Notifier('PRESTATAIRE_MODIFIE')
  @ActionMetier('Mise à jour de la convention d’un prestataire')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: ProviderResponseDto })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['convention'],
      properties: {
        convention: { type: 'string', format: 'binary' },
      },
    },
  })
  @UseInterceptors(
    FileInterceptor('convention', {
      storage: memoryStorage(),
      limits: { fileSize: STORAGE_SETTINGS.maxPdfSize },
      fileFilter: (_req, file, callback) =>
        file.mimetype === PDF_MIME_TYPE
          ? callback(null, true)
          : callback(
              new BadRequestException('La convention doit être un fichier PDF.'),
              false,
            ),
    }),
  )
  async updateConvention(
    @Param('id', ParseIntPipe) idProvider: number,
    @UploadedFile() file?: Express.Multer.File,
  ): Promise<ProviderResponseDto> {
    if (!file) {
      throw new BadRequestException('Le PDF de la convention est obligatoire.');
    }

    let newPath: string | undefined;
    try {
      newPath = await this.fileStorage.savePdf(file, 'convention');
      return await this.updateProviderConventionUseCase.execute(
        idProvider,
        newPath,
      );
    } catch (error) {
      if (newPath) await this.fileStorage.deletePdf(newPath);
      throw error;
    }
  }
}
