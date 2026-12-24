import { Type } from 'class-transformer';
import {
  IsDate,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { DansFenetreJours, DateCalendaire } from '../../../common/validators/date.validators.js';
import { env } from '../../../common/settings/env.validator.js';

export class CreateAttestationDto {
  /** Prestation couverte par le prestataire. */
  @Type(() => Number)
  @IsInt()
  @Min(1)
  prestationID!: number;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  servicePrestataire?: string | null;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  prestataireID!: number;

  @IsString()
  @IsNotEmpty()
  idpBeneficiaire!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  @DateCalendaire()
  @IsDate({ message: '$property : date invalide ou inexistante.' })
  @DansFenetreJours(
    () => env.PEC_JOURS_PASSE_MAX,
    () => env.PEC_JOURS_FUTUR_MAX,
  )
  datePEC!: Date;
}
