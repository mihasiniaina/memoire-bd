import { Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  IsDate,
} from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { DansFenetreJours, DateCalendaire } from '../../../common/validators/date.validators.js';
import { env } from '../../../common/settings/env.validator.js';

export class UpdatePartialAttestationDto {
  @IsOptional()
  @IsString()
  @MaxLength(255)
  naturePrestation?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  servicePrestataire?: string | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  prestataireID?: number | null;

  @IsString()
  idpBeneficiaire?: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  @DateCalendaire()
  @IsDate({ message: '$property : date invalide ou inexistante.' })
  @DansFenetreJours(
    () => env.PEC_JOURS_PASSE_MAX,
    () => env.PEC_JOURS_FUTUR_MAX,
  )
  datePEC!: Date;
}
