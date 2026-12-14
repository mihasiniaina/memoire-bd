import type { Request } from 'express';
import type { TypeGroupe } from '../../generated/prisma/enums.js';
import type { JetonAccesVerifie } from './keycloak/token-verifier.service.js';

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
  /** Revendications du jeton d'accès Keycloak vérifié pour cette requête. */
  jeton: JetonAccesVerifie;
}

export interface RequeteAuthentifiee extends Request {
  auth?: AuthContext;
}
