import { ApiProperty } from '@nestjs/swagger';
import { IsDate } from 'class-validator';
import { DateCalendaire } from '../../../common/validators/date.validators.js';

export class UseAttestationDto {
  @ApiProperty({
    type: String,
    format: 'date',
    example: '2027-01-15',
    description:
      'Jour d’utilisation simulé, à partir du jour de la validation. Il peut être futur ou postérieur à l’expiration.',
  })
  @DateCalendaire()
  @IsDate({ message: 'La date d’utilisation est obligatoire et doit exister au calendrier.' })
  dateUtilisation!: Date;
}
