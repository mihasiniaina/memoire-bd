export type CreateProviderCategory = {
  nom: string;
};

export type UpdatePartialProviderCategory = {
  nom?: string | null;
};

export type ReadProviderCategory = {
  id: number;
  nom: string;
  /** Version de la fiche, à renvoyer dans `If-Match` pour la modifier. */
  version: string;
};
