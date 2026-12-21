import { Matches } from 'class-validator';

/**
 * Adresse Gmail : partie locale de 6 à 30 caractères (lettres, chiffres,
 * points, alias « +… »), sans point en tête/fin ni points consécutifs,
 * suivie de @gmail.com. Le même motif est appliqué côté client (thème
 * Keycloak) : toute modification doit être reportée dans
 * keycloak-theme/src/login/gmail.ts.
 */
export const GMAIL_REGEX =
  /^(?!\.)(?!.*\.\.)[a-z0-9.]{5,29}[a-z0-9](\+[a-z0-9._-]+)?@gmail\.com$/;

export const MESSAGE_GMAIL =
  'L’adresse doit être un compte Gmail valide (exemple@gmail.com).';

/** Indique si l'adresse (normalisée en minuscules, sans espaces) est une adresse Gmail valide. */
export function estGmail(email: string): boolean {
  return GMAIL_REGEX.test(email.trim().toLowerCase());
}

/** Validateur class-validator : à combiner avec une normalisation en minuscules. */
export const IsGmail = () => Matches(GMAIL_REGEX, { message: MESSAGE_GMAIL });
