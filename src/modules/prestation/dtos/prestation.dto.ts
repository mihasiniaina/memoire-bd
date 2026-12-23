import { applyDecorators } from '@nestjs/common';
import { IsOptional, ValidateBy } from 'class-validator';
import { cleTexte } from '../../../common/utils/cle-texte.js';
import { Libelle } from '../../../common/validators/libelle.validators.js';

/** Libellé de référentiel contenant au moins une lettre ou un chiffre. */
function NomPrestation(): PropertyDecorator {
  return applyDecorators(
    Libelle(),
    ValidateBy({
      name: 'nomLisible',
      validator: {
        validate: (value: unknown) => typeof value === 'string' && cleTexte(value) !== '',
        defaultMessage: () => 'Le nom doit contenir au moins une lettre ou un chiffre.',
      },
    }),
  );
}

export class CreatePrestationDto {
  @NomPrestation()
  nom!: string;
}

export class UpdatePrestationDto {
  @IsOptional()
  @NomPrestation()
  nom?: string;
}
