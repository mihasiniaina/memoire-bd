import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, MaxLength, ValidateBy, type ValidationOptions } from 'class-validator';
import { cleTexte } from '../../../common/utils/cle-texte.js';
import { Libelle, LIBELLE_LONGUEUR_MAX } from '../../../common/validators/libelle.validators.js';

/** Au moins une lettre ou un chiffre, sans quoi le nom n'a pas de clé. */
function Lisible(options?: ValidationOptions): PropertyDecorator {
  return ValidateBy(
    {
      name: 'nomLisible',
      validator: {
        validate: (value: unknown) => typeof value === 'string' && cleTexte(value) !== '',
        defaultMessage: () => 'Le nom doit contenir au moins une lettre ou un chiffre.',
      },
    },
    options,
  );
}

/** Libellé de référentiel contenant au moins une lettre ou un chiffre. */
function NomPrestation(): PropertyDecorator {
  return applyDecorators(Libelle(), Lisible());
}

/** Convertit une valeur seule ou un tableau en tableau ; l'absence reste une absence. */
export function enTableau<T>(value: unknown, convertir: (element: unknown) => T): T[] | null | undefined {
  if (value === undefined || value === null) return value;
  return (Array.isArray(value) ? value : [value]).map(convertir);
}

/** Liste de noms de prestation, chacun soumis aux règles de {@link NomPrestation}. */
export function NomsPrestation(): PropertyDecorator {
  return applyDecorators(
    Transform(({ value }: { value: unknown }) =>
      enTableau(value, (nom) => (typeof nom === 'string' ? nom.trim().replace(/\s+/g, ' ') : nom)),
    ),
    IsString({ each: true, message: 'Le nom d’une prestation doit être un texte.' }),
    MaxLength(LIBELLE_LONGUEUR_MAX, {
      each: true,
      message: `Le nom d’une prestation ne doit pas dépasser ${LIBELLE_LONGUEUR_MAX} caractères.`,
    }),
    Lisible({
      each: true,
      message: 'Le nom d’une prestation doit contenir au moins une lettre ou un chiffre.',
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
