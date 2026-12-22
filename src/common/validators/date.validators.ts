import { Transform } from 'class-transformer';
import { ValidateBy, type ValidationOptions } from 'class-validator';

const DATE_ISO = /^(\d{4})-(\d{2})-(\d{2})(?:$|T)/;

/**
 * Remplace `@Type(() => Date)` : convertit la chaîne reçue en `Date` en refusant
 * les dates qui n'existent pas au calendrier. `new Date('2026-02-31')` donne le
 * 3 mars sans erreur ; ici la valeur devient une date invalide, que `@IsDate()`
 * refuse ensuite avec un 400.
 */
export function DateCalendaire(): PropertyDecorator {
  return Transform(({ value }: { value: unknown }) => {
    if (value === undefined || value === null || value === '') return value;
    if (value instanceof Date) return value;
    if (typeof value !== 'string') return new Date(Number.NaN);

    const date = new Date(value);
    const parties = DATE_ISO.exec(value);
    if (!parties) return new Date(Number.NaN);

    const [, annee, mois, jour] = parties.map(Number);
    const reference = new Date(Date.UTC(annee, mois - 1, jour));
    const existe =
      reference.getUTCFullYear() === annee &&
      reference.getUTCMonth() === mois - 1 &&
      reference.getUTCDate() === jour;
    return existe ? date : new Date(Number.NaN);
  });
}

/** Date au plus égale à aujourd'hui (fin de journée incluse). */
export function PasDansLeFutur(options?: ValidationOptions): PropertyDecorator {
  return ValidateBy(
    {
      name: 'pasDansLeFutur',
      validator: {
        validate: (value: unknown) => {
          if (!(value instanceof Date) || Number.isNaN(value.getTime())) return true;
          const finDuJour = new Date();
          finDuJour.setHours(23, 59, 59, 999);
          return value.getTime() <= finDuJour.getTime();
        },
        defaultMessage: () => '$property ne peut pas être dans le futur.',
      },
    },
    options,
  );
}

/** Date postérieure ou égale au 1er janvier de l'année donnée. */
export function AnneeMinimale(
  annee: number,
  options?: ValidationOptions,
): PropertyDecorator {
  return ValidateBy(
    {
      name: 'anneeMinimale',
      constraints: [annee],
      validator: {
        validate: (value: unknown) => {
          if (!(value instanceof Date) || Number.isNaN(value.getTime())) return true;
          return value.getFullYear() >= annee;
        },
        defaultMessage: () => `$property doit être postérieure à ${annee}.`,
      },
    },
    options,
  );
}

/**
 * Date comprise entre aujourd'hui moins `joursPasse()` et aujourd'hui plus
 * `joursFutur()` (journées entières). Les bornes sont lues à chaque validation
 * pour suivre la configuration.
 */
export function DansFenetreJours(
  joursPasse: () => number,
  joursFutur: () => number,
  options?: ValidationOptions,
): PropertyDecorator {
  return ValidateBy(
    {
      name: 'dansFenetreJours',
      validator: {
        validate: (value: unknown) => {
          if (!(value instanceof Date) || Number.isNaN(value.getTime())) return true;
          const min = new Date();
          min.setHours(0, 0, 0, 0);
          min.setDate(min.getDate() - joursPasse());
          const max = new Date();
          max.setHours(23, 59, 59, 999);
          max.setDate(max.getDate() + joursFutur());
          return value >= min && value <= max;
        },
        defaultMessage: () =>
          `$property doit être comprise entre ${joursPasse()} jours avant et ${joursFutur()} jours après aujourd’hui.`,
      },
    },
    options,
  );
}
