import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { NiveauSuperAdmin, TypeGroupe } from '../../../generated/prisma/enums.js';
import {
  CODES_PERMISSIONS,
  type PermissionCode,
} from '../../securite/permissions/permission-codes.js';

export class RoleResumeDto {
  @ApiProperty()
  id!: number;

  @ApiProperty()
  code!: string;

  @ApiProperty()
  nom!: string;
}

export class GroupeResumeDto {
  @ApiProperty()
  id!: number;

  @ApiProperty()
  code!: string;

  @ApiProperty()
  nom!: string;

  @ApiProperty({ enum: TypeGroupe })
  type!: TypeGroupe;
}

export class UtilisateurAuthentifieDto {
  @ApiProperty()
  id!: number;

  @ApiPropertyOptional({ type: String, nullable: true })
  email!: string | null;

  @ApiProperty()
  nom!: string;

  @ApiProperty()
  actif!: boolean;

  @ApiProperty({
    enum: NiveauSuperAdmin,
    enumName: 'NiveauSuperAdmin',
    nullable: true,
    description: 'Titre de super administrateur : gère les rôles, les groupes et les droits.',
  })
  superAdmin!: NiveauSuperAdmin | null;

  @ApiProperty({ type: RoleResumeDto, isArray: true })
  roles!: RoleResumeDto[];

  @ApiProperty({ type: GroupeResumeDto, isArray: true })
  groupes!: GroupeResumeDto[];

  @ApiProperty({
    enum: CODES_PERMISSIONS,
    enumName: 'PermissionCode',
    isArray: true,
  })
  permissions!: PermissionCode[];
}

export class AuthMeDto extends UtilisateurAuthentifieDto {
  @ApiProperty({
    description:
      'Jeton à envoyer dans l’en-tête X-CSRF-Token pour les requêtes mutantes.',
  })
  csrfToken!: string;

  @ApiProperty({
    description:
      'Délai d’inactivité (secondes) après lequel la session expire. Chaque requête le repousse : l’interface s’en sert pour signaler l’expiration sans interroger le serveur.',
  })
  inactiviteSecondes!: number;
}

export class ConnexionUrlDto {
  @ApiProperty()
  url!: string;
}

export class DeconnexionResponseDto {
  @ApiProperty()
  message!: string;

  @ApiPropertyOptional({
    description:
      'URL de déconnexion Keycloak à ouvrir pour terminer la session SSO.',
  })
  url?: string;
}

export class CsrfResponseDto {
  @ApiProperty()
  csrfToken!: string;
}
