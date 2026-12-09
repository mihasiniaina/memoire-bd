import type { Prisma } from '../../../generated/prisma/client.js';
import { Sexe } from '../../personne/personne.types.js';
import { CodeFamille } from '../types/idp.types.js';
import type { ReadBeneficiary } from '../types/beneficiary.types.js';

/** Relations required to build the beneficiary read contract. */
export const BENEFICIARY_INCLUDE = {
  personne: {
    include: {
      agent: true,
      familleAgent: {
        include: { conjoint: true, enfant: true },
      },
    },
  },
} satisfies Prisma.BeneficiaireInclude;

export type BeneficiaryWithRelations = Prisma.BeneficiaireGetPayload<{
  include: typeof BENEFICIARY_INCLUDE;
}>;

/** Identifies the family category from the person's only populated relation. */
function resolveCodeFamille(
  personne: BeneficiaryWithRelations['personne'],
): CodeFamille {
  if (personne.agent) return CodeFamille.AGENT;
  if (personne.familleAgent?.conjoint) return CodeFamille.CONJOINT;
  if (personne.familleAgent?.enfant) return CodeFamille.ENFANT;
  throw new Error(`Person ${personne.id} is not an agent, spouse, or child`);
}

/** Finds the agent linked to the beneficiary directly or through their family. */
function resolveMatricule(
  personne: BeneficiaryWithRelations['personne'],
): number {
  const matricule =
    personne.agent?.matricule ?? personne.familleAgent?.agentMatricule;
  if (!matricule) {
    throw new Error(`Person ${personne.id} is not linked to an agent`);
  }
  return matricule;
}

/** Builds the read contract from the beneficiary and its relations. */
export function toReadBeneficiary(
  beneficiary: BeneficiaryWithRelations,
): ReadBeneficiary {
  const { personne } = beneficiary;
  const { agent, familleAgent } = personne;

  return {
    nom: personne.nom,
    prenom: personne.prenom,
    dateNaissance: personne.dateNaissance,
    sexe: Sexe[personne.sexe],
    idp: beneficiary.idp,
    observationIDP: beneficiary.observationIDP,
    matricule: resolveMatricule(personne),
    codeFamille: resolveCodeFamille(personne),
    carteSocialePath: familleAgent?.carteSocialePath ?? null,
    carteProfessionnellePath: agent?.carteProfessionnellePath ?? null,
  };
}
