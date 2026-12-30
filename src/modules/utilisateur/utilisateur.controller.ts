import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Query,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import {
  ApiBody,
  ApiConsumes,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import { basename, extname } from 'node:path';
import { ImageUploadInterceptor } from '../../common/interceptors/image-upload.interceptor.js';
import { createOptionalImageFilePipe } from '../../common/pipes/image-file.pipe.js';
import { FileStorageService } from '../../infrastructure/storage/file-storage.service.js';
import type { AuthContext } from '../auth/auth.types.js';
import { AuthCourante } from '../auth/decorators/auth-courante.decorator.js';
import { CsrfGuard } from '../auth/guards/csrf.guard.js';
import { ReserveSuperAdmin } from '../securite/authorization/reserve-super-admin.decorator.js';
import { RequiertPermissions } from '../securite/authorization/require-permissions.decorator.js';
import {
  ConfirmationSuperAdminDto,
  CreerUtilisateurDto,
  DefinirGroupesUtilisateurDto,
  DefinirRolesUtilisateurDto,
  FiltresUtilisateursDto,
  ModifierUtilisateurDto,
  UtilisateurReponseAvecMessageDto,
  UtilisateurResponseDto,
} from './dtos/utilisateur.dto.js';
import { SuperAdminService } from './super-admin.service.js';
import { UtilisateurService } from './utilisateur.service.js';
import { Notifier } from '../notification/notifier.decorator.js';
import { ApiIfMatch, VersionAttendue } from '../../common/concurrence/version.js';

const VALIDATION_PAYLOAD = new ValidationPipe({
  transform: true,
  whitelist: true,
  forbidNonWhitelisted: true,
});
const MIME_BY_EXT: Readonly<Record<string, string>> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

/** Administration des comptes utilisateurs (compte local et identité Keycloak). */
@ApiTags('Utilisateurs')
@Controller('utilisateurs')
@UseGuards(CsrfGuard)
export class UtilisateurController {
  constructor(
    private readonly utilisateurs: UtilisateurService,
    private readonly superAdmins: SuperAdminService,
    private readonly fileStorage: FileStorageService,
  ) {}

  /** Liste les utilisateurs selon les filtres (rôles, état actif, recherche sur le nom ou l'e-mail). */
  @Get()
  @RequiertPermissions('utilisateurs.lire')
  @ApiOkResponse({ type: UtilisateurResponseDto, isArray: true })
  @ApiOperation({
    summary: 'Lister les utilisateurs',
    description:
      'Retourne les utilisateurs avec leurs rôles RBAC et leurs groupes.',
  })
  lister(
    @Query() filtres: FiltresUtilisateursDto,
  ): Promise<UtilisateurResponseDto[]> {
    return this.utilisateurs.lister(filtres);
  }

  /** Renvoie un utilisateur avec ses rôles et groupes actifs. */
  @Get(':id')
  @RequiertPermissions('utilisateurs.lire')
  @ApiOkResponse({ type: UtilisateurResponseDto })
  @ApiOperation({
    summary: 'Consulter un utilisateur',
    description: 'Retourne le détail de l’utilisateur demandé.',
  })
  obtenir(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<UtilisateurResponseDto> {
    return this.utilisateurs.obtenir(id);
  }

  /**
   * Crée l'utilisateur et envoie son invitation. L'image de profil facultative est
   * supprimée si la création échoue.
   *
   * @param donnees - Nom, e-mail, rôles et groupes.
   * @param contexte - Utilisateur courant, enregistré comme auteur de l'invitation.
   * @param image - Image de profil facultative.
   */
  @Post()
  @Notifier('UTILISATEUR_CREE')
  @RequiertPermissions('utilisateurs.inviter')
  @ApiCreatedResponse({ type: UtilisateurReponseAvecMessageDto })
  @ApiOperation({
    summary: 'Créer un utilisateur et lui envoyer une invitation',
    description:
      'Crée l’identité Keycloak, le compte local et envoie l’e-mail d’invitation Keycloak.',
  })
  @HttpCode(HttpStatus.CREATED)
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['nom', 'email'],
      properties: {
        nom: { type: 'string' },
        email: { type: 'string', format: 'email' },
        roles: {
          type: 'string',
          description: 'Codes de rôles séparés par des virgules.',
        },
        groupes: {
          type: 'string',
          description: 'Identifiants de groupes séparés par des virgules.',
        },
        profil: { type: 'string', format: 'binary' },
      },
    },
  })
  @UseInterceptors(ImageUploadInterceptor('profil'))
  @UsePipes(VALIDATION_PAYLOAD)
  async creer(
    @Body() donnees: CreerUtilisateurDto,
    @AuthCourante() contexte: AuthContext,
    @UploadedFile(createOptionalImageFilePipe())
    image?: Express.Multer.File,
  ): Promise<UtilisateurReponseAvecMessageDto> {
    const profil = image
      ? await this.fileStorage.saveImage(image, 'profil')
      : undefined;
    try {
      return await this.utilisateurs.creer(contexte.utilisateur, donnees, { profil });
    } catch (erreur: unknown) {
      if (profil !== undefined) await this.fileStorage.deleteImage(profil);
      throw erreur;
    }
  }

  /**
   * Modifie l'utilisateur. Une nouvelle image de profil remplace l'ancienne,
   * qui est supprimée après succès ; la nouvelle est supprimée en cas d'échec.
   */
  @Patch(':id')
  @ApiIfMatch()
  @Notifier('UTILISATEUR_MODIFIE')
  @RequiertPermissions('utilisateurs.modifier')
  @ApiOkResponse({ type: UtilisateurReponseAvecMessageDto })
  @ApiOperation({
    summary: 'Modifier un utilisateur',
    description: 'Met à jour les informations fournies pour un utilisateur.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        nom: { type: 'string' },
        email: { type: 'string', format: 'email' },
        profil: { type: 'string', format: 'binary' },
      },
    },
  })
  @UseInterceptors(ImageUploadInterceptor('profil'))
  @UsePipes(VALIDATION_PAYLOAD)
  async modifier(
    @Param('id', ParseIntPipe) id: number,
    @Body() donnees: ModifierUtilisateurDto,
    @AuthCourante() contexte: AuthContext,
    @UploadedFile(createOptionalImageFilePipe())
    image?: Express.Multer.File,
    @VersionAttendue() version?: Date,
  ): Promise<UtilisateurReponseAvecMessageDto> {
    const ancienProfil = image
      ? (await this.utilisateurs.obtenir(id)).profil
      : undefined;
    const nouveauProfil = image
      ? await this.fileStorage.saveImage(image, 'profil')
      : undefined;
    let utilisateur: UtilisateurResponseDto;
    try {
      utilisateur = await this.utilisateurs.modifier(contexte.utilisateur, id, donnees, {
        profil: nouveauProfil,
        version,
      });
    } catch (erreur: unknown) {
      if (nouveauProfil !== undefined) {
        await this.fileStorage.deleteImage(nouveauProfil);
      }
      throw erreur;
    }
    if (
      ancienProfil !== undefined &&
      ancienProfil !== null &&
      nouveauProfil !== undefined
    ) {
      await this.fileStorage.deleteImage(ancienProfil);
    }
    return {
      message: 'L’utilisateur a été modifié avec succès.',
      utilisateur,
    };
  }

  /** Remplace les rôles directs de l'utilisateur. */
  @Put(':id/roles')
  @Notifier('UTILISATEUR_MODIFIE')
  @ReserveSuperAdmin()
  @ApiOkResponse({ type: UtilisateurResponseDto })
  @ApiOperation({ summary: 'Définir les rôles directs d’un utilisateur' })
  definirRoles(
    @Param('id', ParseIntPipe) id: number,
    @Body() donnees: DefinirRolesUtilisateurDto,
    @AuthCourante() contexte: AuthContext,
  ): Promise<UtilisateurResponseDto> {
    return this.utilisateurs.definirRoles(contexte.utilisateur, id, donnees.roles);
  }

  /** Remplace les groupes de l'utilisateur. */
  @Put(':id/groupes')
  @Notifier('UTILISATEUR_MODIFIE')
  @ReserveSuperAdmin()
  @ApiOkResponse({ type: UtilisateurResponseDto })
  @ApiOperation({ summary: 'Définir les groupes d’un utilisateur' })
  definirGroupes(
    @Param('id', ParseIntPipe) id: number,
    @Body() donnees: DefinirGroupesUtilisateurDto,
    @AuthCourante() contexte: AuthContext,
  ): Promise<UtilisateurResponseDto> {
    return this.utilisateurs.definirGroupes(contexte.utilisateur, id, donnees.groupes);
  }

  /** Désactive l'utilisateur, révoque ses sessions et désactive son identité Keycloak. */
  @Post(':id/desactiver')
  @Notifier('UTILISATEUR_MODIFIE')
  @RequiertPermissions('utilisateurs.supprimer')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: UtilisateurReponseAvecMessageDto })
  @ApiOperation({
    summary: 'Désactiver un utilisateur',
    description:
      'Désactive le compte local, révoque ses sessions et désactive l’identité Keycloak.',
  })
  async desactiver(
    @Param('id', ParseIntPipe) id: number,
    @AuthCourante() contexte: AuthContext,
  ): Promise<UtilisateurReponseAvecMessageDto> {
    const utilisateur = await this.utilisateurs.desactiver(contexte.utilisateur, id);
    return {
      message: 'L’utilisateur a été désactivé.',
      utilisateur,
    };
  }

  /** Réactive l'utilisateur et son identité Keycloak. Même permission que la désactivation. */
  @Post(':id/reactiver')
  @Notifier('UTILISATEUR_MODIFIE')
  @RequiertPermissions('utilisateurs.supprimer')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: UtilisateurReponseAvecMessageDto })
  @ApiOperation({
    summary: 'Réactiver un utilisateur',
    description: 'Réactive le compte local et l’identité Keycloak.',
  })
  async reactiver(
    @Param('id', ParseIntPipe) id: number,
    @AuthCourante() contexte: AuthContext,
  ): Promise<UtilisateurReponseAvecMessageDto> {
    const utilisateur = await this.utilisateurs.reactiver(contexte.utilisateur, id);
    return {
      message: 'L’utilisateur a été réactivé.',
      utilisateur,
    };
  }

  /** Nomme un utilisateur super admin (deuxième niveau : il gère les droits). */
  @Post(':id/super-admin/nommer')
  @Notifier('SUPER_ADMIN_NOMME')
  @ReserveSuperAdmin('PRINCIPAL')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: UtilisateurReponseAvecMessageDto })
  @ApiOperation({
    summary: 'Nommer un super admin',
    description: 'Le compte doit être actif et la personne s’être déjà connectée.',
  })
  async nommerSuperAdmin(
    @Param('id', ParseIntPipe) id: number,
    @Body() { email }: ConfirmationSuperAdminDto,
    @AuthCourante() contexte: AuthContext,
  ): Promise<UtilisateurReponseAvecMessageDto> {
    await this.superAdmins.nommer(contexte.utilisateur, id, email);
    const utilisateur = await this.utilisateurs.obtenir(id);
    return { message: `${utilisateur.nom} est super admin.`, utilisateur };
  }

  /** Retire le titre de super admin ; le compte, ses rôles et ses groupes ne changent pas. */
  @Post(':id/super-admin/retirer')
  @Notifier('SUPER_ADMIN_RETIRE')
  @ReserveSuperAdmin('PRINCIPAL')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: UtilisateurReponseAvecMessageDto })
  @ApiOperation({ summary: 'Retirer le titre de super admin' })
  async retirerSuperAdmin(
    @Param('id', ParseIntPipe) id: number,
    @AuthCourante() contexte: AuthContext,
  ): Promise<UtilisateurReponseAvecMessageDto> {
    await this.superAdmins.retirer(contexte.utilisateur, id);
    const utilisateur = await this.utilisateurs.obtenir(id);
    return { message: `${utilisateur.nom} n’est plus super admin.`, utilisateur };
  }

  /** Transmet le titre de principal à un autre super admin ; l'ancien reste super admin. */
  @Post(':id/super-admin/transmettre')
  @Notifier('SUPER_ADMIN_TRANSMIS')
  @ReserveSuperAdmin('PRINCIPAL')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: UtilisateurReponseAvecMessageDto })
  @ApiOperation({ summary: 'Transmettre le titre de super admin principal' })
  async transmettreSuperAdmin(
    @Param('id', ParseIntPipe) id: number,
    @Body() { email }: ConfirmationSuperAdminDto,
    @AuthCourante() contexte: AuthContext,
  ): Promise<UtilisateurReponseAvecMessageDto> {
    await this.superAdmins.transmettre(contexte.utilisateur, id, email);
    const utilisateur = await this.utilisateurs.obtenir(id);
    return { message: `${utilisateur.nom} est le super admin principal.`, utilisateur };
  }

  /**
   * Diffuse l'image de profil de l'utilisateur.
   *
   * @throws NotFoundException si l'utilisateur n'a pas d'image, si son type est invalide ou si le fichier est absent.
   */
  @Get(':id/profil')
  @RequiertPermissions('utilisateurs.lire')
  @ApiProduces('image/png', 'image/jpeg', 'image/webp')
  @ApiOkResponse({
    description: 'Image de profil de l’utilisateur.',
    schema: { type: 'string', format: 'binary' },
  })
  async obtenirProfil(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<StreamableFile> {
    const { profil } = await this.utilisateurs.obtenir(id);
    if (profil === null) {
      throw new NotFoundException(
        `L’utilisateur ${id} n’a pas d’image de profil.`,
      );
    }
    const mimeType = MIME_BY_EXT[extname(profil).toLowerCase()];
    if (mimeType === undefined) {
      throw new NotFoundException('Le type de l’image de profil est invalide.');
    }
    const stream = await this.fileStorage.openImage(profil);
    if (stream === null) {
      throw new NotFoundException('L’image de profil est introuvable.');
    }
    return new StreamableFile(stream, {
      type: mimeType,
      disposition: `inline; filename="${basename(profil)}"`,
    });
  }
}
