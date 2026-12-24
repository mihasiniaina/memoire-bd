import { ApiProperty } from '@nestjs/swagger';
import { Matches } from 'class-validator';

const MOIS = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Période de mois entiers, bornes incluses. */
export class PeriodeMoisQueryDto {
  @ApiProperty({ example: '2026-11', description: 'Premier mois inclus (AAAA-MM).' })
  @Matches(MOIS, { message: 'du doit être au format AAAA-MM.' })
  du!: string;

  @ApiProperty({
    example: '2026-12',
    description: 'Dernier mois inclus (AAAA-MM). Identique à `du` pour un seul mois.',
  })
  @Matches(MOIS, { message: 'au doit être au format AAAA-MM.' })
  au!: string;
}
