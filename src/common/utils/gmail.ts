import { ValidateBy } from 'class-validator';
import { env } from '../settings/env.validator.js';

/**
 * Adresse Gmail : partie locale de 6 à 30 caractères (lettres, chiffres,
 * points, alias « +… »), sans point en tête/fin ni points consécutifs,
 * suivie de @gmail.com. Le même motif est appliqué côté client (thème
 * Keycloak) : toute modification doit être reportée dans
 * keycloak-theme/src/login/gmail.ts.
 */
export const GMAIL_REGEX =
  /^(?!\.)(?!.*\.\.)[a-z0-9.]{5,29}[a-z0-9](\+[a-z0-9._-]+)?@gmail\.com$/;

/** Adresse e-mail simple : partie locale @ domaine. */
const EMAIL_REGEX = /^[a-z0-9._%+-]+@([a-z0-9-]+\.)+[a-z]{2,}$/;

/** Domaines autorisés, lus depuis `DOMAINES_EMAIL_AUTORISES` (par défaut gmail.com). */
export function domainesAutorises(): string[] {
  return env.DOMAINES_EMAIL_AUTORISES.split(',')
    .map((d) => d.trim().toLowerCase().replace(/^@/, ''))
    .filter(Boolean);
}

/** Message d'erreur listant les domaines acceptés. */
export function messageEmailAutorise(): string {
  return `L’adresse doit appartenir à un domaine autorisé : ${domainesAutorises()
    .map((d) => `@${d}`)
    .join(', ')}.`;
}

/**
 * Indique si l'adresse (normalisée en minuscules, sans espaces) appartient à un
 * domaine autorisé. Les adresses Gmail gardent leur contrôle de format strict.
 */
export function estEmailAutorise(email: string): boolean {
  const adresse = email.trim().toLowerCase();
  const domaine = adresse.split('@')[1] ?? '';
  if (!domainesAutorises().includes(domaine)) return false;
  return domaine === 'gmail.com'
    ? GMAIL_REGEX.test(adresse)
    : EMAIL_REGEX.test(adresse);
}

/** Validateur class-validator : à combiner avec une normalisation en minuscules. */
export const IsEmailAutorise = () =>
  ValidateBy({
    name: 'emailAutorise',
    validator: {
      validate: (valeur: unknown) =>
        typeof valeur === 'string' && estEmailAutorise(valeur),
      defaultMessage: () => messageEmailAutorise(),
    },
  });
