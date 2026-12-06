import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  RoleUtilisateur,
  TypeGroupe,
} from '../../../generated/prisma/enums.js';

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

  @ApiProperty({ enum: RoleUtilisateur })
  role!: RoleUtilisateur;

  @ApiProperty()
  actif!: boolean;

  @ApiProperty({ type: RoleResumeDto, isArray: true })
  roles!: RoleResumeDto[];

  @ApiProperty({ type: GroupeResumeDto, isArray: true })
  groupes!: GroupeResumeDto[];

  @ApiProperty({ type: String, isArray: true })
  permissions!: string[];
}

export class AuthMeDto extends UtilisateurAuthentifieDto {
  @ApiProperty({
    description:
      'Jeton à envoyer dans l’en-tête X-CSRF-Token pour les requêtes mutantes.',
  })
  csrfToken!: string;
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
