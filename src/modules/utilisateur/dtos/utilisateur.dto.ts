import { Transform } from 'class-transformer';
import {
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEmail,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { NiveauSuperAdmin, TypeGroupe } from '../../../generated/prisma/enums.js';
import { InvitationResponseDto } from '../../securite/invitations/dtos/invitation.dto.js';
import { IsEmailAutorise } from '../../../common/utils/gmail.js';

const nettoyerNom = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
const normaliserEmail = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

const versCodes = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  return value
    .split(',')
    .map((code) => code.trim().toUpperCase())
    .filter((code) => code.length > 0);
};

const versIdentifiants = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  return value
    .split(',')
    .map((identifiant) => identifiant.trim())
    .filter((identifiant) => identifiant.length > 0)
    .map((identifiant) => Number(identifiant));
};

const versBooleen = ({ value }: { value: unknown }) => {
  if (value === 'true' || value === true) return true;
  if (value === 'false' || value === false) return false;
  return value;
};

export class CreerUtilisateurDto {
  @Transform(nettoyerNom)
  @IsString({ message: 'Le nom doit être une chaîne de caractères.' })
  @IsNotEmpty({ message: 'Le nom est obligatoire.' })
  nom!: string;

  @Transform(normaliserEmail)
  @IsEmail({}, { message: 'L’adresse e-mail est invalide.' })
  @IsEmailAutorise()
  @MaxLength(254)
  email!: string;

  @IsOptional()
  @Transform(versCodes)
  @IsArray({ message: 'Les rôles doivent être une liste.' })
  @ArrayUnique({ message: 'Les rôles ne peuvent pas être répétés.' })
  @IsString({
    each: true,
    message: 'Chaque rôle doit être identifié par son code.',
  })
  roles?: string[];

  @IsOptional()
  @Transform(versIdentifiants)
  @IsArray({ message: 'Les groupes doivent être une liste.' })
  @ArrayUnique({ message: 'Un groupe ne peut pas être répété.' })
  @IsInt({
    each: true,
    message: 'Chaque groupe doit être identifié par son numéro.',
  })
  groupes?: number[];
}

export class ModifierUtilisateurDto {
  @IsOptional()
  @Transform(nettoyerNom)
  @IsString({ message: 'Le nom doit être une chaîne de caractères.' })
  @IsNotEmpty({ message: 'Le nom ne peut pas être vide.' })
  nom?: string;

  @ValidateIf((_objet: object, valeur: unknown) => valeur !== undefined)
  @Transform(normaliserEmail)
  @IsEmail({}, { message: 'L’adresse e-mail est invalide.' })
  @IsEmailAutorise()
  @MaxLength(254)
  email?: string;

}

export class DefinirRolesUtilisateurDto {
  @IsArray({ message: 'Les rôles doivent être une liste.' })
  @ArrayUnique({ message: 'Les rôles ne peuvent pas être répétés.' })
  @IsString({
    each: true,
    message: 'Chaque rôle doit être identifié par son code.',
  })
  roles!: string[];
}

export class DefinirGroupesUtilisateurDto {
  @IsArray({ message: 'Les groupes doivent être une liste.' })
  @ArrayUnique({ message: 'Un groupe ne peut pas être répété.' })
  @IsInt({
    each: true,
    message: 'Chaque groupe doit être identifié par son numéro.',
  })
  groupes!: number[];
}

export class ConfirmationSuperAdminDto {
  @ApiProperty({ description: 'Adresse e-mail de la personne, saisie pour confirmer l’action.' })
  @Transform(normaliserEmail)
  @IsString({ message: 'L’adresse e-mail de confirmation est obligatoire.' })
  @IsNotEmpty({ message: 'L’adresse e-mail de confirmation est obligatoire.' })
  @MaxLength(254)
  email!: string;
}

export class FiltresUtilisateursDto {
  @IsOptional()
  @IsString({ message: 'Le filtre de rôle doit être une chaîne.' })
  role?: string;

  @IsOptional()
  @Transform(versBooleen)
  @IsBoolean({ message: 'Le filtre actif doit être un booléen.' })
  actif?: boolean;

  @IsOptional()
  @IsString({ message: 'La recherche doit être une chaîne.' })
  @MaxLength(255)
  recherche?: string;
}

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

export class UtilisateurResponseDto {
  @ApiProperty()
  id!: number;

  @ApiPropertyOptional({ type: String, nullable: true })
  keycloakId!: string | null;

  @ApiProperty()
  nom!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  email!: string | null;

  @ApiProperty()
  actif!: boolean;

  @ApiProperty({ enum: NiveauSuperAdmin, enumName: 'NiveauSuperAdmin', nullable: true })
  superAdmin!: NiveauSuperAdmin | null;

  @ApiProperty({
    type: Date,
    nullable: true,
    description: 'Première connexion à l’application ; vide si la personne ne s’est jamais connectée.',
  })
  premiereConnexionLe!: Date | null;

  @ApiProperty({
    description: 'La personne a créé son compte depuis l’invitation, même si elle ne s’est pas encore connectée.',
  })
  compteCree!: boolean;

  @ApiPropertyOptional({ type: String, nullable: true })
  profil!: string | null;

  @ApiProperty({ type: RoleResumeDto, isArray: true })
  roles!: RoleResumeDto[];

  @ApiProperty({ type: GroupeResumeDto, isArray: true })
  groupes!: GroupeResumeDto[];

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty()
  updatedAt!: Date;

  @ApiProperty({ description: 'Version de la fiche, à renvoyer dans If-Match pour la modifier.' })
  version!: string;
}

export class UtilisateurReponseAvecMessageDto {
  @ApiProperty()
  message!: string;

  @ApiProperty({ type: UtilisateurResponseDto })
  utilisateur!: UtilisateurResponseDto;

  @ApiPropertyOptional({ type: InvitationResponseDto })
  invitation?: InvitationResponseDto;
}

export class MessageResponseDto {
  @ApiProperty()
  message!: string;
}
