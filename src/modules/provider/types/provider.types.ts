export const ProviderStatus = {
  PRIVE: 'PRIVE',
  PUBLIC: 'PUBLIC',
} as const;
export type ProviderStatus =
  (typeof ProviderStatus)[keyof typeof ProviderStatus];

export type PrestationCouverte = { id: number; nom: string };

/** Prestations choisies dans la fiche. */
export type ChoixPrestations = {
  /** Prestations existantes. */
  prestationIDs?: number[] | null;
  /** Noms absents de la liste, créés avec le prestataire. */
  nouvellesPrestations?: string[] | null;
};

export type CreateProvider = {
  nom: string;
  adresse: string;
  statut: ProviderStatus;
  nif: string;
  stat: string;
  dateDebutConvention: Date;
  dateFinConvention: Date;
  echeanceRenouvellement?: string | null;
  echeanceResiliation?: string | null;
  observation?: string | null;
  lieuID: number;
  categorieID: number;
  conventionPath: string;
};

export type UpdatePartialProvider = Partial<
  Omit<CreateProvider, 'conventionPath'>
>;

export type ReadProvider = {
  id: number;
  nom: string;
  adresse: string;
  statut: ProviderStatus;
  nif: string;
  stat: string;
  dateDebutConvention: Date;
  dateFinConvention: Date;
  /** Prestations couvertes, par nom. */
  prestations: PrestationCouverte[];
  echeanceRenouvellement: string | null;
  echeanceResiliation: string | null;
  observation: string | null;
  lieuID: number;
  categorieID: number;
  /** Version de la fiche, à renvoyer dans `If-Match` pour la modifier. */
  version: string;
};

export type FilterProvider = {
  lieuID?: number;
  categorieID?: number;
  /** Partie du nom, sans tenir compte de la casse. */
  nom?: string;
};
