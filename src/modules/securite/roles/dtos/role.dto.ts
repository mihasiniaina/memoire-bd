import { Transform } from 'class-transformer';
import {
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { RoleUtilisateur } from '../../../../generated/prisma/enums.js';
import { PermissionResponseDto } from '../../dtos/securite.dto.js';

const normaliserCode = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toUpperCase() : value;
const nettoyerTexte = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

const CODE_ROLE = /^[A-Z][A-Z0-9_]{1,99}$/;

export class CreerRoleDto {
  @Transform(normaliserCode)
  @IsString({ message: 'Le code du rôle doit être une chaîne.' })
  @IsNotEmpty({ message: 'Le code du rôle est obligatoire.' })
  @Matches(CODE_ROLE, {
    message:
      'Le code du rôle doit commencer par une lettre et ne contenir que des lettres majuscules, des chiffres et des tirets bas.',
  })
  code!: string;

  @Transform(nettoyerTexte)
  @IsString({ message: 'Le nom du rôle doit être une chaîne.' })
  @IsNotEmpty({ message: 'Le nom du rôle est obligatoire.' })
  @MaxLength(150)
  nom!: string;

  @IsOptional()
  @Transform(nettoyerTexte)
  @IsString({ message: 'La description doit être une chaîne.' })
  @MaxLength(2000)
  description?: string;

  @IsOptional()
  @IsEnum(RoleUtilisateur, {
    message: 'Le rôle de facturation associé est invalide.',
  })
  roleFacturation?: RoleUtilisateur;
}

export class ModifierRoleDto {
  @IsOptional()
  @Transform(nettoyerTexte)
  @IsString({ message: 'Le nom du rôle doit être une chaîne.' })
  @IsNotEmpty({ message: 'Le nom du rôle ne peut pas être vide.' })
  @MaxLength(150)
  nom?: string;

  @ValidateIf((_objet: object, valeur: unknown) => valeur !== undefined)
  @Transform(nettoyerTexte)
  @IsString({ message: 'La description doit être une chaîne.' })
  @MaxLength(2000)
  description?: string | null;

  @ValidateIf((_objet: object, valeur: unknown) => valeur !== undefined)
  @IsEnum(RoleUtilisateur, {
    message: 'Le rôle de facturation associé est invalide.',
  })
  roleFacturation?: RoleUtilisateur | null;

  @IsOptional()
  @IsBoolean({ message: 'Le champ actif doit être un booléen.' })
  actif?: boolean;
}

export class DefinirPermissionsRoleDto {
  @IsArray({ message: 'Les permissions doivent être une liste.' })
  @ArrayUnique({ message: 'Les permissions ne peuvent pas être répétées.' })
  @IsString({
    each: true,
    message: 'Chaque permission doit être identifiée par son code.',
  })
  permissions!: string[];
}

export class RoleResponseDto {
  @ApiProperty()
  id!: number;

  @ApiProperty()
  code!: string;

  @ApiProperty()
  nom!: string;

  @ApiProperty({ type: String, nullable: true })
  description!: string | null;

  @ApiProperty({ enum: RoleUtilisateur, nullable: true })
  roleFacturation!: RoleUtilisateur | null;

  @ApiProperty()
  estSysteme!: boolean;

  @ApiProperty()
  actif!: boolean;

  @ApiProperty({ type: PermissionResponseDto, isArray: true })
  permissions!: PermissionResponseDto[];

  @ApiProperty()
  nombreUtilisateurs!: number;

  @ApiProperty()
  nombreGroupes!: number;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty()
  updatedAt!: Date;
}
