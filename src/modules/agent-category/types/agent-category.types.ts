export type CreateAgentCategory = {
  codeCategory: string;
};

export type UpdatePartialAgentCategory = {
  codeCategory?: string | null;
};

export type ReadAgentCategory = {
  id: number;
  codeCategory: string;
  /** Version de la fiche, à renvoyer dans `If-Match` pour la modifier. */
  version: string;
};
