import { Type } from 'class-transformer';
import {
  IsInt,
  IsNotEmpty,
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
  /** Prestation couverte par le prestataire ; absente, elle ne change pas. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  prestationID?: number | null;

  /** Service du prestataire ; absent, il ne change pas ; `null`, il est effacé. */
  @IsOptional()
  @IsString()
  @MaxLength(255)
  servicePrestataire?: string | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  prestataireID?: number | null;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  idpBeneficiaire?: string | null;

  // D9 : modification partielle, chaque champ est facultatif.
  @ApiProperty({ type: String, format: 'date-time', required: false })
  @IsOptional()
  @DateCalendaire()
  @IsDate({ message: '$property : date invalide ou inexistante.' })
  @DansFenetreJours(
    () => env.PEC_JOURS_PASSE_MAX,
    () => env.PEC_JOURS_FUTUR_MAX,
  )
  datePEC?: Date;
}
