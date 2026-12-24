import { jugerPrestataires, type PrestataireAJuger } from './avis-prestataire.js';

const p = (utilisees: number, options: Partial<PrestataireAJuger> = {}): PrestataireAJuger => ({
  utilisees,
  seulPour: [],
  recent: false,
  ...options,
});

describe('jugerPrestataires', () => {
  it('garde le seul prestataire de la ville pour une prestation, même peu ou pas utilisé', () => {
    expect(jugerPrestataires([p(0, { seulPour: ['Radiologie'] }), p(20), p(20)])[0]).toBe('A_GARDER');
  });

  it('examine un prestataire remplaçable sous la moitié de la médiane, pas à la moitié', () => {
    // Médiane 20, seuil 10.
    expect(jugerPrestataires([p(9), p(10), p(20), p(30), p(40)])).toEqual([
      'A_EXAMINER', 'UTILE', 'UTILE', 'UTILE', 'UTILE',
    ]);
  });

  it('examine un prestataire jamais utilisé, même si personne ne l’est', () => {
    expect(jugerPrestataires([p(0), p(0)])).toEqual(['A_EXAMINER', 'A_EXAMINER']);
  });

  it('ne juge pas une convention récente, qui ne compte pas dans la médiane', () => {
    // Avec le récent, la médiane serait 10 et le premier « utile ».
    expect(jugerPrestataires([p(8), p(20), p(20), p(0, { recent: true }), p(0, { recent: true, seulPour: ['Radiologie'] })])).toEqual([
      'A_EXAMINER', 'UTILE', 'UTILE', 'TROP_RECENT', 'TROP_RECENT',
    ]);
  });

  it('accepte une liste vide', () => {
    expect(jugerPrestataires([])).toEqual([]);
  });
});
