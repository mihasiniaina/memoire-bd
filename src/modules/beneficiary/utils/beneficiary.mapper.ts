import type { Prisma } from '../../../generated/prisma/client.js';
import { Sexe } from '../../personne/personne.types.js';
import { CodeFamille } from '../types/idp.types.js';
import type { ReadBeneficiary } from '../types/beneficiary.types.js';
import { versionDe } from '../../../common/concurrence/version.js';

/** Relations nécessaires pour construire le contrat de lecture d'un bénéficiaire. */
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

/** Bénéficiaire chargé avec {@link BENEFICIARY_INCLUDE}. */
export type BeneficiaryWithRelations = Prisma.BeneficiaireGetPayload<{
  include: typeof BENEFICIARY_INCLUDE;
}>;

/** Déduit la catégorie familiale de la seule relation renseignée de la personne (agent, conjoint ou enfant). */
function resolveCodeFamille(
  personne: BeneficiaryWithRelations['personne'],
): CodeFamille {
  if (personne.agent) return CodeFamille.AGENT;
  if (personne.familleAgent?.conjoint) return CodeFamille.CONJOINT;
  if (personne.familleAgent?.enfant) return CodeFamille.ENFANT;
  throw new Error(`Person ${personne.id} is not an agent, spouse, or child`);
}

/** Renvoie le matricule de l'agent lié au bénéficiaire, directement ou par sa famille. */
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

/**
 * Construit le contrat de lecture à partir du bénéficiaire et de ses relations.
 *
 * @throws Error si la personne n'est ni agent, ni conjoint, ni enfant, ou n'est liée à aucun agent.
 */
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
    version: versionDe(beneficiary.updatedAt),
    matricule: resolveMatricule(personne),
    codeFamille: resolveCodeFamille(personne),
    carteSocialePath: familleAgent?.carteSocialePath ?? null,
    carteProfessionnellePath: agent?.carteProfessionnellePath ?? null,
  };
}
