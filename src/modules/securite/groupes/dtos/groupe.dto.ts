import { Transform } from 'class-transformer';
import {
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { TypeGroupe } from '../../../../generated/prisma/enums.js';

const normaliserCode = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toUpperCase() : value;
const nettoyerTexte = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

const CODE_GROUPE = /^[A-Z][A-Z0-9_]{1,99}$/;

export class CreerGroupeDto {
  @Transform(normaliserCode)
  @IsString({ message: 'Le code du groupe doit être une chaîne.' })
  @IsNotEmpty({ message: 'Le code du groupe est obligatoire.' })
  @Matches(CODE_GROUPE, {
    message:
      'Le code du groupe doit commencer par une lettre et ne contenir que des lettres majuscules, des chiffres et des tirets bas.',
  })
  code!: string;

  @Transform(nettoyerTexte)
  @IsString({ message: 'Le nom du groupe doit être une chaîne.' })
  @IsNotEmpty({ message: 'Le nom du groupe est obligatoire.' })
  @MaxLength(150)
  nom!: string;

  @IsOptional()
  @Transform(nettoyerTexte)
  @IsString({ message: 'La description doit être une chaîne.' })
  @MaxLength(2000)
  description?: string;

  @IsOptional()
  @IsEnum(TypeGroupe, { message: 'Le type de groupe est invalide.' })
  type?: TypeGroupe;
}

export class ModifierGroupeDto {
  @IsOptional()
  @Transform(nettoyerTexte)
  @IsString({ message: 'Le nom du groupe doit être une chaîne.' })
  @IsNotEmpty({ message: 'Le nom du groupe ne peut pas être vide.' })
  @MaxLength(150)
  nom?: string;

  @ValidateIf((_objet: object, valeur: unknown) => valeur !== undefined)
  @Transform(nettoyerTexte)
  @IsString({ message: 'La description doit être une chaîne.' })
  @MaxLength(2000)
  description?: string | null;

  @IsOptional()
  @IsEnum(TypeGroupe, { message: 'Le type de groupe est invalide.' })
  type?: TypeGroupe;

  @IsOptional()
  @IsBoolean({ message: 'Le champ actif doit être un booléen.' })
  actif?: boolean;
}

export class DefinirRolesGroupeDto {
  @IsArray({ message: 'Les rôles doivent être une liste.' })
  @ArrayUnique({ message: 'Les rôles ne peuvent pas être répétés.' })
  @IsString({
    each: true,
    message: 'Chaque rôle doit être identifié par son code.',
  })
  roles!: string[];
}

export class DefinirMembresGroupeDto {
  @IsArray({ message: 'Les membres doivent être une liste.' })
  @ArrayUnique({ message: 'Un membre ne peut pas être répété.' })
  @IsInt({
    each: true,
    message: 'Chaque membre doit être identifié par son numéro.',
  })
  utilisateurs!: number[];
}

export class GroupeRoleResumeDto {
  @ApiProperty()
  id!: number;

  @ApiProperty()
  code!: string;

  @ApiProperty()
  nom!: string;
}

export class GroupeMembreResumeDto {
  @ApiProperty()
  id!: number;

  @ApiProperty()
  nom!: string;

  @ApiProperty({ type: String, nullable: true })
  email!: string | null;

  @ApiProperty()
  actif!: boolean;
}

export class GroupeResponseDto {
  @ApiProperty()
  id!: number;

  @ApiProperty()
  code!: string;

  @ApiProperty()
  nom!: string;

  @ApiProperty({ type: String, nullable: true })
  description!: string | null;

  @ApiProperty({ enum: TypeGroupe })
  type!: TypeGroupe;

  @ApiProperty()
  actif!: boolean;

  @ApiProperty({ type: GroupeRoleResumeDto, isArray: true })
  roles!: GroupeRoleResumeDto[];

  @ApiProperty()
  nombreMembres!: number;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty()
  updatedAt!: Date;
}

export class GroupeDetailResponseDto extends GroupeResponseDto {
  @ApiProperty({ type: GroupeMembreResumeDto, isArray: true })
  membres!: GroupeMembreResumeDto[];
}
