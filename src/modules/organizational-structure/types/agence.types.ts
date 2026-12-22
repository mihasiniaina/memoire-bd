export type ReadAgence = {
  codeAgence: string;
  nomAgence: string;
  /** Version de la fiche (lecture seulement), à renvoyer dans `If-Match` pour la modifier. */
  version?: string;
};

export type CreateAgence = ReadAgence;

export type UpdateAgence = Partial<Omit<CreateAgence, 'codeAgence'>>;
