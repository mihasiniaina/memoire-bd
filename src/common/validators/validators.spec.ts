import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { IsDate, IsOptional, validateSync } from 'class-validator';
import { AnneeMinimale, DateCalendaire, PasDansLeFutur } from './date.validators.js';
import { Libelle } from './libelle.validators.js';

class DateDto {
  @DateCalendaire()
  @IsDate()
  @PasDansLeFutur()
  @AnneeMinimale(1900)
  date!: Date;
}

class LibelleDto {
  @IsOptional()
  @Libelle()
  nom?: string;
}

const erreursDate = (date: unknown) =>
  validateSync(plainToInstance(DateDto, { date })).flatMap((e) => Object.keys(e.constraints ?? {}));

describe('DateCalendaire', () => {
  it('accepte une date réelle', () => {
    expect(erreursDate('2024-02-29')).toEqual([]);
    expect(erreursDate('2020-05-10T08:00:00.000Z')).toEqual([]);
  });

  it('refuse une date inexistante au lieu de la décaler', () => {
    expect(erreursDate('2026-02-31')).toContain('isDate');
    expect(erreursDate('2023-02-29')).toContain('isDate');
    expect(erreursDate('n’importe quoi')).toContain('isDate');
  });

  it('refuse une date future et une date trop ancienne', () => {
    expect(erreursDate('2099-01-01')).toContain('pasDansLeFutur');
    expect(erreursDate('1850-01-01')).toContain('anneeMinimale');
  });
});

describe('Libelle', () => {
  const lire = (nom: unknown) => {
    const dto = plainToInstance(LibelleDto, { nom });
    return { nom: dto.nom, erreurs: validateSync(dto).length };
  };

  it('nettoie les espaces', () => {
    expect(lire('  Ville   QA ')).toEqual({ nom: 'Ville QA', erreurs: 0 });
  });

  it('refuse un nom vide ou trop long', () => {
    expect(lire('   ').erreurs).toBe(1);
    expect(lire('x'.repeat(101)).erreurs).toBe(1);
  });
});
