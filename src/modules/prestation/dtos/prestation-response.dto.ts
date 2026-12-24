import { ApiProperty } from '@nestjs/swagger';
import type { ReadPrestation } from '../types/prestation.types.js';

export class PrestationResponseDto implements ReadPrestation {
  @ApiProperty()
  id!: number;

  @ApiProperty()
  nom!: string;

  @ApiProperty({ description: 'Nombre de prestataires qui couvrent la prestation.' })
  nombrePrestataires!: number;

  @ApiProperty({ description: 'Version de la fiche, à renvoyer dans If-Match pour la modifier.' })
  version!: string;
}
