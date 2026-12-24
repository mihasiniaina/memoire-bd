import { calculerExpiration } from './validite.js';

const jour = (date: Date) => date.toISOString();

describe('calculerExpiration', () => {
  it('ajoute la durée au jour de la validation, changement d’année compris', () => {
    expect(jour(calculerExpiration(new Date('2026-12-21T09:00:00Z'), 30))).toBe('2027-01-20T00:00:00.000Z');
  });

  it('compte le jour d’Antananarivo (UTC+3), pas celui d’UTC', () => {
    expect(jour(calculerExpiration(new Date('2026-12-21T22:30:00Z'), 30))).toBe('2027-01-21T00:00:00.000Z');
  });
});
