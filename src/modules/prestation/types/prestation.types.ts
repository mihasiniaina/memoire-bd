export type CreatePrestation = {
  nom: string;
};

export type UpdatePartialPrestation = {
  nom?: string | null;
};

export type ReadPrestation = {
  id: number;
  nom: string;
  /** Nombre de prestataires actifs qui couvrent la prestation. */
  nombrePrestataires: number;
  /** Version de la fiche, à renvoyer dans `If-Match` pour la modifier. */
  version: string;
};
