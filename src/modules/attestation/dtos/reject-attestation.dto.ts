import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, MaxLength, ValidateBy } from 'class-validator';
import { cleTexte } from '../../../common/utils/cle-texte.js';

export const MOTIF_LONGUEUR_MAX = 100;
export const EXPLICATION_LONGUEUR_MAX = 500;

export class RejectAttestationDto {
  @ApiProperty({
    maxLength: MOTIF_LONGUEUR_MAX,
    description:
      'Motif du refus, en saisie libre. S’il existe déjà (accents, majuscules et ponctuation ignorés), sa première formulation est reprise.',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value,
  )
  @MaxLength(MOTIF_LONGUEUR_MAX, {
    message: `Le motif du refus ne doit pas dépasser ${MOTIF_LONGUEUR_MAX} caractères.`,
  })
  @ValidateBy({
    name: 'motifLisible',
    validator: {
      validate: (value: unknown) => typeof value === 'string' && cleTexte(value) !== '',
      defaultMessage: () =>
        'Le motif du refus est obligatoire et doit contenir au moins une lettre ou un chiffre.',
    },
  })
  motif!: string;

  @ApiProperty({
    type: String,
    required: false,
    nullable: true,
    maxLength: EXPLICATION_LONGUEUR_MAX,
    description: 'Détails facultatifs.',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() || null : value,
  )
  @IsOptional()
  @IsString({ message: 'L’explication doit être un texte.' })
  @MaxLength(EXPLICATION_LONGUEUR_MAX, {
    message: `L’explication ne doit pas dépasser ${EXPLICATION_LONGUEUR_MAX} caractères.`,
  })
  explication?: string | null;
}
