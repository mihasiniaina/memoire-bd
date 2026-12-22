import type { ReadService } from './service.types.js';

export type ReadDirection = {
  codeDirection: string;
  nom: string;
  /** Version de la fiche (lecture seulement), à renvoyer dans `If-Match` pour la modifier. */
  version?: string;
};

export type CreateDirection = ReadDirection;

export type UpdateDirection = Partial<Omit<CreateDirection, 'codeDirection'>>;

export type ReadDirectionWithServices = ReadDirection & {
  services: ReadService[];
};
