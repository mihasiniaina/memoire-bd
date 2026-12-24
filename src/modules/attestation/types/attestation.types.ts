import type { StatutPEC } from '../../agent/types/agent.types.js';
import type { CodeFamille } from '../../beneficiary/types/idp.types.js';
import type { ReadBeneficiary } from '../../beneficiary/types/beneficiary.types.js';

export const StatutAttestation = {
  EN_ATTENTE: 'EN_ATTENTE',
  VALIDEE: 'VALIDEE',
  REFUSEE: 'REFUSEE',
} as const;
export type StatutAttestation =
  (typeof StatutAttestation)[keyof typeof StatutAttestation];

export const BackOfficeFrontOffice = {
  RETRAITE: 'RETRAITE',
  DIRECTION: 'DIRECTION',
  AGENCE: 'AGENCE',
} as const;
export type BackOfficeFrontOffice =
  (typeof BackOfficeFrontOffice)[keyof typeof BackOfficeFrontOffice];

export type DecisionAttestation = Extract<
  StatutAttestation,
  'VALIDEE' | 'REFUSEE'
>;


export type CreateAttestation = {
  attestationPath: string | null;
  prestationID: number;
  /** Nom de la prestation au jour de la demande. */
  naturePrestation: string;
  servicePrestataire?: string | null;
  prestataireID: number;
  idpBeneficiaire: string;
  datePEC: Date;
};

export type UpdatePartialAttestation = {
  attestationPath?: string | null;
  prestationID?: number | null;
  naturePrestation?: string | null;
  servicePrestataire?: string | null;
  prestataireID?: number | null;
  idpBeneficiaire?: string | null;
  datePEC?: Date | null;
};

/** Refus d'une demande : motif retenu et détails facultatifs. */
export type RefusAttestation = {
  motifRefusID: number;
  explication: string | null;
};

/** Motif de refus et nombre d'attestations concernées. */
export type MotifRefus = {
  id: number;
  libelle: string;
  utilisations: number;
};

export type ReadAttestation = {
  id: number;
  attestationPath: string | null;
  dateValidation: Date | null;
  /** Dernier jour de validité ; `null` si l'attestation n'est pas validée. */
  dateExpiration: Date | null;
  /** Jour d'utilisation (simulé) ; `null` si non utilisée. */
  dateUtilisation: Date | null;
  dateRefus: Date | null;
  /** `null` si non refusée, ou refusée avant l'enregistrement des motifs. */
  motifRefus: string | null;
  explicationRefus: string | null;
  naturePrestation: string;
  /** `null` : demande en texte libre, antérieure à la liste des prestations. */
  prestationID: number | null;
  servicePrestataire: string | null;
  statut: StatutAttestation;
  prestataireID: number;
  idpBeneficiaire: string;
  datePEC: Date;
  createdAt: Date;
  /** Version de la fiche, à renvoyer dans `If-Match` pour la modifier. */
  version: string;
  attestationStatut: StatutAttestation;
  beneficiary: ReadBeneficiary;
  /** Libellés d'affichage, fournis par les listes (P4). */
  libelles?: LibellesAttestation;
};

/**
 * Libellés affichés dans la liste des PEC (P4) : la page n'a plus à charger les
 * agents, prestataires, lieux, services et directions en entier pour les retrouver.
 */
export type LibellesAttestation = {
  prestataire: string | null;
  lieu: string | null;
  agent: {
    nom: string;
    prenom: string;
    statutPEC: StatutPEC;
    observationMatricule: string | null;
  } | null;
  /** « Retraité », nom de la direction, « Agence », ou `null`. */
  affectation: string | null;
};

export type FamilleData = {
  sexe: string;
  nom: string;
  prenom: string;
  dateNaissance: Date;
};

export type AgentData = {
  sexe: string;
  nom: string;
  prenom: string;
  matricule: number;
  statusPEC: string;
  backofficefrontoffice: BackOfficeFrontOffice;
  nomFonction: string | null;
  nomDirection: string | null;
  nomAgence: string | null;
  acte: string;
  service_prestataire?: string | null;
  nomEtablissement: string;
  localite: string;
};

export type AttestationData = {
  reference: string;
  image: string | null;
  codeFamille: CodeFamille;
  famille: FamilleData | null;
  agent: AgentData;
  idp: string;
  datePEC: Date;
};
