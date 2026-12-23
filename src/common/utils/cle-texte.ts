/**
 * Clé de comparaison d'un texte (motif de refus, prestation) : sans accents, majuscules, ponctuation
 * ni espaces superflus. Deux saisies de même clé désignent la même chose.
 * Pluriels, fautes de frappe et synonymes restent distincts.
 *
 * @returns La clé, vide si le texte ne contient ni lettre (latine) ni chiffre.
 */
export function cleTexte(texte: string): string {
  return texte
    .replace(/œ/gi, 'oe')
    .replace(/æ/gi, 'ae')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}
