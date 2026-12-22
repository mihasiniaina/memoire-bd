export type CreateLieu = {
  nom: string;
};

export type UpdatePartialLieu = {
  nom?: string | null;
};

export type ReadLieu = {
  id: number;
  nom: string;
  /** Version de la fiche, à renvoyer dans `If-Match` pour la modifier. */
  version: string;
};
