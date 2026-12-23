const FUSEAU = 'Indian/Antananarivo';

/** Jour de `instant` à Antananarivo, à minuit UTC comme les colonnes `DATE`. */
export function jourLocal(instant: Date): Date {
  const jour = new Intl.DateTimeFormat('en-CA', { timeZone: FUSEAU }).format(instant);
  return new Date(`${jour}T00:00:00.000Z`);
}

/**
 * Dernier jour de validité d'une attestation : jour de la validation à
 * Antananarivo + `joursValidite`. Renvoyé à minuit UTC, comme les colonnes `DATE`.
 */
export function calculerExpiration(dateValidation: Date, joursValidite: number): Date {
  const expiration = jourLocal(dateValidation);
  expiration.setUTCDate(expiration.getUTCDate() + joursValidite);
  return expiration;
}
