/** Nom de famille de remplacement quand la personne n'a qu'un seul mot pour nom. */
const NOM_PAR_DEFAUT = 'CEM';

/**
 * Sépare un nom complet en prénom et nom de famille. Keycloak exige les deux : s'il en
 * manque un, il les redemande à la première connexion.
 *
 * @param nomComplet - Nom du compte dans l'application, par exemple « Administrateur CEM ».
 */
export function separerNom(nomComplet: string): { firstName: string; lastName: string } {
  const [prenom, ...reste] = nomComplet.trim().split(/\s+/);
  return { firstName: prenom, lastName: reste.join(' ') || NOM_PAR_DEFAUT };
}
