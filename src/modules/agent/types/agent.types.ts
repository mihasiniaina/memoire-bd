import type { ReadPersonne } from '../../personne/personne.types.js';

export type ReadPersonneAgent = ReadPersonne & {
  agent: ReadAgent;
};

export const AgentType = {
  AGENT_ACTIF: 'AGENT_ACTIF',
  AGENT_RETRAITE: 'AGENT_RETRAITE',
} as const;
export type AgentType = (typeof AgentType)[keyof typeof AgentType];

export const StatutPEC = {
  AGENT: 'AGENT',
  DIRECTEUR: 'DIRECTEUR',
  CHEF_SERVICE: 'CHEF_SERVICE',
  CHEF_AGENCE: 'CHEF_AGENCE',
} as const;
export type StatutPEC = (typeof StatutPEC)[keyof typeof StatutPEC];

export type CreateAgent = {
  id: number;
  matricule: number;
  fonction?: string | null;
  statutPEC: StatutPEC;
  observationMatricule?: string | null;
  carteProfessionnellePath: string;
  dateEntree: Date;
  agentType: AgentType;
  structureID?: string | null;
  serviceID?: string | null;
  categorieID?: string | null;
};

export type ReadAgent = {
  /** Version de la fiche, à renvoyer dans `If-Match` pour la modifier. */
  version: string;
  id: number;
  matricule: number;
  fonction?: string | null;
  statutPEC: StatutPEC;
  observationMatricule?: string | null;
  carteProfessionnellePath: string;
  dateEntree: Date;
  agentType: AgentType;
  structureID?: string | null;
  codeDirection?: string | null;
  codeService?: string | null;
  codeAgence?: string | null;
  categorieID?: string | null;
  /** Date de création de la ligne agent. */
  dateAjout: Date;
  /** Nom de l'utilisateur qui a créé l'agent ; nul si inconnu. */
  ajoutePar: string | null;
};

export type UpdatePartialAgent = {
  matricule: number;
  /** Force la date de modification (version de la fiche). */
  updatedAt?: Date;
  fonction?: string | null;
  statutPEC?: StatutPEC | null;
  observationMatricule?: string | null;
  dateEntree?: Date | null;
  agentType?: AgentType | null;
  structureID?: string | null;
  codeService?: string | null;
  /** Efface le service : l'agent quitte sa direction sans en recevoir un autre. */
  retirerService?: boolean;
  categorieID?: string | null;
};
