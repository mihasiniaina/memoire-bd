import type { Sexe } from '../../personne/personne.types.js';
import type { BackOfficeFrontOffice } from './agent.enum.types.js';
import type { StatutPEC } from './agent.types.js';
import type { Readable } from 'node:stream';

export type AgentCardFile = {
  stream: Readable;
  mimeType: string;
  fileName: string;
};

export type AgentUseCaseTypes = {
  matricule: number;
  nom: string;
  prenom: string;
  statutPEC: StatutPEC;
  dateNaissance: Date;
  sexe: Sexe;
  backOfficeFrontOffice: BackOfficeFrontOffice;
  observationMatricule?: string | null;
  carteProfessionnellePath: string;
  dateEntree: Date;

  fonction?: string | null;
  categorieID?: string | null;
  structureID?: string | null;
  codeService?: string | null;
  /** Renseignés en lecture seulement (absents à la création). */
  dateAjout?: Date;
  ajoutePar?: string | null;
  version?: string;
};

/** Agent tel que la lecture le renvoie : avec sa date d'ajout et son auteur. */
export type AgentReadResult = AgentUseCaseTypes & {
  version: string;
  dateAjout: Date;
  ajoutePar: string | null;
};

export type AgentUpdatePartial = {
  matricule: number;
  nom?: string | null;
  prenom?: string | null;
  statutPEC?: StatutPEC | null;
  dateNaissance?: Date | null;
  sexe?: Sexe | null;
  backOfficeFrontOffice?: BackOfficeFrontOffice | null;
  observationMatricule?: string | null;
  dateEntree?: Date | null;

  fonction?: string | null;
  categorieID?: string | null;
  structureID?: string | null;
  codeService?: string | null;
};

export type AgentUpdateProfCard = {
  matricule: number;
  carteProfessionnellePath: string;
};
export type FilterOptions = {
  backOfficeFrontOffice?: BackOfficeFrontOffice | null;
  codeDirection?: string | null;
  codeService?: string | null;
  codeAgence?: string | null;
};
