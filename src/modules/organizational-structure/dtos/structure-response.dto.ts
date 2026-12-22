import { ApiProperty } from '@nestjs/swagger';
import type { ReadAgence } from '../types/agence.types.js';
import type { ReadDirectionWithServices } from '../types/direction.types.js';
import type { ReadService } from '../types/service.types.js';

export class AgenceResponseDto implements ReadAgence {
  @ApiProperty()
  codeAgence!: string;

  @ApiProperty()
  nomAgence!: string;

  // Toujours renseignée en lecture ; optionnelle en TypeScript car le type de
  // lecture sert aussi à la création.
  @ApiProperty({ required: true, description: 'Version de la fiche, à renvoyer dans If-Match pour la modifier.' })
  version?: string;
}

export class ServiceResponseDto implements ReadService {
  @ApiProperty()
  codeService!: string;

  @ApiProperty()
  nom!: string;

  @ApiProperty()
  codeDirection!: string;

  // Toujours renseignée en lecture ; optionnelle en TypeScript car le type de
  // lecture sert aussi à la création.
  @ApiProperty({ required: true, description: 'Version de la fiche, à renvoyer dans If-Match pour la modifier.' })
  version?: string;
}

class DirectionResponseDto {
  @ApiProperty()
  codeDirection!: string;

  @ApiProperty()
  nom!: string;

  // Toujours renseignée en lecture ; optionnelle en TypeScript car le type de
  // lecture sert aussi à la création.
  @ApiProperty({ required: true, description: 'Version de la fiche, à renvoyer dans If-Match pour la modifier.' })
  version?: string;
}

export class DirectionAvecServicesResponseDto
  extends DirectionResponseDto
  implements ReadDirectionWithServices
{
  @ApiProperty({ type: [ServiceResponseDto] })
  services!: ServiceResponseDto[];
}
