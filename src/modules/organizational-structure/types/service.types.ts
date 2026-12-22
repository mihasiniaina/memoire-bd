export type ReadService = {
  codeService: string;
  nom: string;
  codeDirection: string;
  /** Version de la fiche (lecture seulement), à renvoyer dans `If-Match` pour la modifier. */
  version?: string;
};

export type CreateService = ReadService;

export type UpdateService = Partial<Omit<CreateService, 'codeService'>>;
