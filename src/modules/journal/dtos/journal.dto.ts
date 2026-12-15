import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Matches, Max, Min } from 'class-validator';

const MOIS = /^\d{4}-(0[1-9]|1[0-2])$/;

export class PeriodeJournalQueryDto {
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

export class JournalQueryDto extends PeriodeJournalQueryDto {
  @ApiPropertyOptional({ type: Number, default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @ApiPropertyOptional({ type: Number, default: 50, minimum: 1, maximum: 200 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  taille = 50;
}

export class ModificationLisibleDto {
  @ApiProperty({ example: 'Téléphone' })
  champ!: string;

  @ApiProperty({ type: String, nullable: true, example: '034 11 222 33' })
  avant!: string | null;

  @ApiProperty({ type: String, nullable: true, example: '034 44 555 66' })
  apres!: string | null;
}

export class DetailLisibleDto {
  @ApiProperty({ example: 'Création' })
  operation!: string;

  @ApiProperty({ example: 'Agent' })
  element!: string;

  @ApiProperty({ example: 'RAKOTO Jean (matricule 1042)' })
  designation!: string;

  @ApiProperty({ type: ModificationLisibleDto, isArray: true })
  modifications!: ModificationLisibleDto[];
}

export class ActionLisibleDto {
  @ApiProperty({ example: '14/12/2026 10:32' })
  date!: string;

  @ApiProperty({ example: 'Andrews R.' })
  utilisateur!: string;

  @ApiProperty({ example: 'Création d’un agent' })
  action!: string;

  @ApiProperty({ type: DetailLisibleDto, isArray: true })
  details!: DetailLisibleDto[];
}

export class PeriodeLisibleDto {
  @ApiProperty({ example: '2026-11' })
  du!: string;

  @ApiProperty({ example: '2026-12' })
  au!: string;

  @ApiProperty({ example: 'de novembre 2026 à décembre 2026' })
  libelle!: string;
}

export class JournalPageDto {
  @ApiProperty({ type: PeriodeLisibleDto })
  periode!: PeriodeLisibleDto;

  @ApiProperty({ description: 'Nombre total d’actions sur la période.' })
  total!: number;

  @ApiProperty()
  page!: number;

  @ApiProperty()
  taille!: number;

  @ApiProperty({ type: ActionLisibleDto, isArray: true })
  actions!: ActionLisibleDto[];
}
