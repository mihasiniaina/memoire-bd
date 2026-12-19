import { describe, expect, it } from 'vitest';
import { construireUrlApresConnexion } from './redirection-frontend.js';

const FRONT = 'http://localhost:5173';

describe('construireUrlApresConnexion', () => {
  it('ajoute le marqueur de succès à la page demandée', () => {
    expect(construireUrlApresConnexion(FRONT, '/agents')).toBe(
      'http://localhost:5173/agents?connexion=reussie',
    );
  });

  it("garde les paramètres et l'ancre de la page demandée", () => {
    expect(construireUrlApresConnexion(FRONT, '/agents?page=2#liste')).toBe(
      'http://localhost:5173/agents?page=2&connexion=reussie#liste',
    );
  });

  it("renvoie vers l'accueil du front sans page demandée", () => {
    expect(construireUrlApresConnexion(FRONT)).toBe(
      'http://localhost:5173/?connexion=reussie',
    );
  });

  it('ne duplique pas un marqueur déjà présent', () => {
    expect(
      construireUrlApresConnexion(FRONT, '/agents?connexion=reussie'),
    ).toBe('http://localhost:5173/agents?connexion=reussie');
  });
});
