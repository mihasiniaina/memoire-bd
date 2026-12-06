import type { Request } from 'express';
import type {
  RoleUtilisateur,
  TypeGroupe,
} from '../../generated/prisma/enums.js';

export interface RoleResume {
  id: number;
  code: string;
  nom: string;
}

export interface GroupeResume {
  id: number;
  code: string;
  nom: string;
  type: TypeGroupe;
}

export interface UtilisateurAuthentifie {
  id: number;
  keycloakId: string | null;
  email: string | null;
  nom: string;
  role: RoleUtilisateur;
  actif: boolean;
  roles: RoleResume[];
  groupes: GroupeResume[];
  permissions: string[];
}

export interface AuthContext {
  /** Identifiant haché de la session (la valeur brute reste dans le cookie). */
  sessionId: string;
  utilisateur: UtilisateurAuthentifie;
  csrfToken: string;
}

export interface RequeteAuthentifiee extends Request {
  auth?: AuthContext;
}
