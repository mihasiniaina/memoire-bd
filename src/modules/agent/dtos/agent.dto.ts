import {
  Min,
  IsDate,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
} from 'class-validator';
import { Type, Expose } from 'class-transformer';
import { PartialType, OmitType } from '@nestjs/mapped-types';
import { Sexe } from '../../personne/personne.types.js';
import { BackOfficeFrontOffice } from '../types/agent.enum.types.js';
import { StatutPEC } from '../types/agent.types.js';
import { Transform } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { DateCalendaire, PasDansLeFutur, AnneeMinimale } from '../../../common/validators/date.validators.js';

export class AgentInputDto {
  @IsNotEmpty()
  @Type(() => Number)
  @IsInt({ message: 'Le matricule doit être un nombre entier.' })
  @Min(1, { message: 'Le matricule doit être un entier positif.' })
  matricule!: number;

  @IsString()
  @IsNotEmpty()
  nom!: string;

  @IsString()
  @IsNotEmpty()
  prenom!: string;

  @IsEnum(StatutPEC)
  statutPEC!: StatutPEC;

  @DateCalendaire()
  @IsDate({ message: '$property : date invalide ou inexistante.' })
  @PasDansLeFutur()
  @AnneeMinimale(1900)
  dateNaissance!: Date;

  @IsEnum(Sexe)
  sexe!: Sexe;

  @IsEnum(BackOfficeFrontOffice)
  backOfficeFrontOffice!: BackOfficeFrontOffice;

  @IsOptional()
  @IsString()
  observationMatricule?: string | null;

  @DateCalendaire()
  @IsDate({ message: '$property : date invalide ou inexistante.' })
  dateEntree!: Date;

  @IsOptional()
  @IsString()
  fonction?: string | null;

  @IsOptional()
  @IsString()
  categorieID?: string | null;

  @IsOptional()
  @IsString()
  structureID?: string | null;

  @IsOptional()
  @IsString()
  codeService?: string | null;
}

export class AgentUpdateDto extends PartialType(
  OmitType(AgentInputDto, ['matricule'] as const),
) {
  nom?: string;
  prenom?: string;
  statutPEC?: StatutPEC;
  dateNaissance?: Date;
  sexe?: Sexe;
  backOfficeFrontOffice?: BackOfficeFrontOffice;
  observationMatricule?: string | null;
  dateEntree?: Date;
  fonction?: string | null;
  categorieID?: string | null;
  structureID?: string | null;
  codeService?: string | null;
}

export class AgentSearchNameDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  value!: string;
}

export class AgentSearchFilterDto {
  @ApiPropertyOptional({ enum: BackOfficeFrontOffice })
  @IsOptional()
  @IsEnum(BackOfficeFrontOffice)
  backOfficeFrontOffice?: BackOfficeFrontOffice;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  codeDirection?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  codeService?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  codeAgence?: string;
}

export class AgentCreateMultipartDto extends AgentInputDto {
  @ApiProperty({ type: 'string', format: 'binary' })
  image!: any;
}

export class AgentCardMultipartDto {
  @ApiProperty({ type: 'string', format: 'binary' })
  image!: any;
}
