import { Transform } from 'class-transformer';
import { applyDecorators } from '@nestjs/common';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

/** Longueur maximale d'un libellé de référentiel (lieu, catégorie…). */
export const LIBELLE_LONGUEUR_MAX = 100;

/**
 * Libellé de référentiel : espaces de début et de fin retirés, espaces internes
 * réduits à un seul, puis non vide et limité à {@link LIBELLE_LONGUEUR_MAX}.
 * Une valeur composée uniquement d'espaces devient vide et est refusée.
 */
export function Libelle(): PropertyDecorator {
  return applyDecorators(
    Transform(({ value }: { value: unknown }) =>
      typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value,
    ),
    IsString({ message: 'Le nom doit être un texte.' }),
    IsNotEmpty({ message: 'Le nom est obligatoire.' }),
    MaxLength(LIBELLE_LONGUEUR_MAX, {
      message: `Le nom ne doit pas dépasser ${LIBELLE_LONGUEUR_MAX} caractères.`,
    }),
  );
}
