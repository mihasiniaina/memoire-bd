import { cleTexte } from './cle-texte.js';

describe('cleTexte', () => {
  it.each([
    ['Pièce manquante', 'piece manquante'],
    ['  PIÈCE  MANQUANTE. ', 'piece manquante'],
    ['L’agent n’est plus actif', "l'agent n'est plus actif"],
    ['Hors œuvre', 'hors oeuvre'],
  ])('« %s » et « %s » ont la même clé', (a, b) => {
    expect(cleTexte(a)).toBe(cleTexte(b));
  });

  it('ne fusionne ni les pluriels ni les synonymes', () => {
    const cles = ['Pièce manquante', 'Pièces manquantes', 'Il manque une pièce'].map(cleTexte);
    expect(new Set(cles).size).toBe(3);
  });

  it('est vide sans lettre ni chiffre', () => {
    expect(cleTexte(' ... ')).toBe('');
  });
});
