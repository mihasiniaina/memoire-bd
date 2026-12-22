import type { Agent, Personne } from '../../../generated/prisma/client.js';
import {
  AgentType,
  StatutPEC,
  type ReadAgent,
  type ReadPersonneAgent,
} from '../types/agent.types.js';
import { Sexe, type ReadPersonne } from '../../personne/personne.types.js';
import { versionDe } from '../../../common/concurrence/version.js';

/** Convertit le sexe Prisma vers l'enum public du module Personne. */
export function mapPersonneToRead(personne: Personne): ReadPersonne {
  return { ...personne, sexe: Sexe[personne.sexe] };
}

/** Convertit un agent Prisma (noms de champs et enums) vers le contrat de lecture, avec la date et l'auteur de l'ajout. */
export function mapAgentToRead(
  agent: Agent & { createdByUser?: { nom: string } | null },
): ReadAgent {
  return {
    dateAjout: agent.createdAt,
    ajoutePar: agent.createdByUser?.nom ?? null,
    id: agent.id,
    version: versionDe(agent.updatedAt),
    matricule: agent.matricule,
    observationMatricule: agent.observationMatricule,
    carteProfessionnellePath: agent.carteProfessionnellePath,
    dateEntree: agent.dateEntree,
    statutPEC: StatutPEC[agent.statutPEC],
    agentType: AgentType[agent.agentType],
    structureID: agent.structureID,
    codeService: agent.serviceID,
    fonction: agent.fonction,
    categorieID: agent.categorieID,
  };
}

/** Combine la personne et l'agent chargés par Prisma dans le contrat de lecture. */
export function mapAgentWithPersonneToRead(
  agentWithPersonne: Agent & {
    personne: Personne;
    createdByUser?: { nom: string } | null;
  },
): ReadPersonneAgent {
  const { personne, ...agent } = agentWithPersonne;
  return {
    ...mapPersonneToRead(personne),
    agent: mapAgentToRead(agent),
  };
}
