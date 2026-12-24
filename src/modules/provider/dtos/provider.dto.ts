import {
  IsDate,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { applyDecorators } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ProviderStatus } from '../types/provider.types.js';
import { DateCalendaire } from '../../../common/validators/date.validators.js';
import { enTableau, NomsPrestation } from '../../prestation/dtos/prestation.dto.js';

/** Identifiants reçus en JSON ou en multipart, où un seul élément arrive sans tableau. */
function ListeIdentifiants(): PropertyDecorator {
  return applyDecorators(
    Transform(({ value }: { value: unknown }) => enTableau(value, Number)),
    IsInt({ each: true, message: 'Prestation inconnue.' }),
    Max(2_147_483_647, { each: true, message: 'Prestation inconnue.' }),
  );
}

export class CreateProviderDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  nom!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  adresse!: string;

  @ApiProperty({ enum: ProviderStatus })
  @IsEnum(ProviderStatus)
  statut!: ProviderStatus;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  nif!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  stat!: string;

  @ApiProperty({ type: String, format: 'date', example: '2026-01-01' })
  @DateCalendaire()
  @IsDate({ message: '$property : date invalide ou inexistante.' })
  dateDebutConvention!: Date;

  @ApiProperty({ type: String, format: 'date', example: '2026-12-31' })
  @DateCalendaire()
  @IsDate({ message: '$property : date invalide ou inexistante.' })
  dateFinConvention!: Date;

  @ApiPropertyOptional({
    type: [Number],
    description: 'Prestations existantes couvertes : la liste complète, qui remplace la précédente.',
  })
  @IsOptional()
  @ListeIdentifiants()
  prestationIDs?: number[];

  @ApiPropertyOptional({
    type: [String],
    description:
      'Noms à ajouter à la liste commune et au prestataire (droit prestations.creer). Un nom déjà connu désigne la prestation existante.',
  })
  @IsOptional()
  @NomsPrestation()
  nouvellesPrestations?: string[];

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  echeanceRenouvellement?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  echeanceResiliation?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  observation?: string | null;

  @ApiProperty({ type: Number })
  @Type(() => Number)
  @IsInt()
  lieuID!: number;

  @ApiProperty({ type: Number })
  @Type(() => Number)
  @IsInt()
  categorieID!: number;
}

export class UpdateProviderDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  nom?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  adresse?: string;

  @ApiPropertyOptional({ enum: ProviderStatus })
  @IsOptional()
  @IsEnum(ProviderStatus)
  statut?: ProviderStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  nif?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  stat?: string;

  @ApiPropertyOptional({ type: String, format: 'date' })
  @IsOptional()
  @DateCalendaire()
  @IsDate({ message: '$property : date invalide ou inexistante.' })
  dateDebutConvention?: Date;

  @ApiPropertyOptional({ type: String, format: 'date' })
  @IsOptional()
  @DateCalendaire()
  @IsDate({ message: '$property : date invalide ou inexistante.' })
  dateFinConvention?: Date;

  @ApiPropertyOptional({
    type: [Number],
    description: 'Prestations existantes couvertes : la liste complète, qui remplace la précédente.',
  })
  @IsOptional()
  @ListeIdentifiants()
  prestationIDs?: number[];

  @ApiPropertyOptional({
    type: [String],
    description:
      'Noms à ajouter à la liste commune et au prestataire (droit prestations.creer). Un nom déjà connu désigne la prestation existante.',
  })
  @IsOptional()
  @NomsPrestation()
  nouvellesPrestations?: string[];

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  echeanceRenouvellement?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  echeanceResiliation?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  observation?: string | null;

  @ApiPropertyOptional({ type: Number })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  lieuID?: number;

  @ApiPropertyOptional({ type: Number })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  categorieID?: number;
}
