import { ApiProperty } from '@nestjs/swagger';

/** Motif de refus déjà saisi, proposé en autocomplétion. */
export class MotifRefusResponseDto {
  @ApiProperty()
  id!: number;

  @ApiProperty()
  libelle!: string;

  @ApiProperty({ description: 'Nombre d’attestations refusées pour ce motif.' })
  utilisations!: number;
}
