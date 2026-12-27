import { separerNom } from './nom-keycloak.js';

describe('separerNom', () => {
  it.each([
    ['Essai Principal', 'Essai', 'Principal'],
    ['  Jean   de  La Fontaine ', 'Jean', 'de La Fontaine'],
    ['Administrateur', 'Administrateur', 'CEM'],
  ])('« %s » remplit toujours les deux champs', (nom, firstName, lastName) => {
    expect(separerNom(nom)).toEqual({ firstName, lastName });
  });
});
