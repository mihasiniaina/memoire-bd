import { CodeFamille, SUFFIXE_CODE } from '../types/idp.types.js';

/** Lève une erreur si la valeur n'est pas un entier positif ou nul. */
function assertEntierPositif(value: number, label: string): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(
      `${label} must be a non-negative integer (received: ${value})`,
    );
  }
}

/** Formate le matricule sur au moins 3 chiffres. */
function formatMatricule(matricule: number): string {
  assertEntierPositif(matricule, 'employee ID');
  return String(matricule).padStart(3, '0');
}

/** Formate le numéro de conjoint ou d'enfant sur 2 chiffres (0 à 99). */
function formatNumero(numero: number): string {
  assertEntierPositif(numero, 'number');
  if (numero > 99) {
    throw new Error(`number must be between 0 and 999 (received: ${numero})`);
  }
  return String(numero).padStart(2, '0');
}

/**
 * Construit l'IDP d'un bénéficiaire : matricule sur 3 chiffres, suffixe de la
 * catégorie familiale, puis numéro sur 2 chiffres (`01` pour l'agent).
 *
 * @param matricule - Matricule de l'agent.
 * @param codeFamille - Catégorie : agent, conjoint ou enfant.
 * @param numEnfant - Numéro de l'enfant, obligatoire pour un enfant.
 * @param numConjoint - Numéro du conjoint, obligatoire pour un conjoint.
 * @throws Error si un numéro requis manque ou si une valeur est hors limites.
 */
export function buildCodeFamille(
  matricule: number,
  codeFamille: CodeFamille,
  numEnfant?: number,
  numConjoint?: number,
): string {
  let num: number;

  switch (codeFamille) {
    case CodeFamille.AGENT:
      num = 1;
      break;
    case CodeFamille.CONJOINT:
      if (numConjoint == null) {
        throw new Error('numConjoint is required for a spouse');
      }
      num = numConjoint;
      break;
    case CodeFamille.ENFANT:
      if (numEnfant == null) {
        throw new Error('numEnfant is required for a child');
      }
      num = numEnfant;
      break;
  }

  return `${formatMatricule(matricule)}${SUFFIXE_CODE[codeFamille]}${formatNumero(num)}`;
}
