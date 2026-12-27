import type { Request } from 'express';
import type { NiveauSuperAdmin, TypeGroupe } from '../../generated/prisma/enums.js';
import type { JetonAccesVerifie } from './keycloak/token-verifier.service.js';

/** Rôle de l'utilisateur, sous forme résumée. */
export interface RoleResume {
  id: number;
  code: string;
  nom: string;
}

/** Groupe de l'utilisateur, sous forme résumée. */
export interface GroupeResume {
  id: number;
  code: string;
  nom: string;
  type: TypeGroupe;
}

/** Utilisateur connecté avec ses rôles, groupes et permissions effectives. */
export interface UtilisateurAuthentifie {
  id: number;
  keycloakId: string | null;
  email: string | null;
  nom: string;
  actif: boolean;
  /** Titre de super administrateur, ou `null`. */
  superAdmin: NiveauSuperAdmin | null;
  roles: RoleResume[];
  groupes: GroupeResume[];
  permissions: string[];
}

/** Contexte d'authentification attaché à la requête par `TokenAuthMiddleware`. */
export interface AuthContext {
  /** Identifiant haché de la session (la valeur brute reste dans le cookie). */
  sessionId: string;
  utilisateur: UtilisateurAuthentifie;
  csrfToken: string;
  /** Revendications du jeton d'accès Keycloak vérifié pour cette requête. */
  jeton: JetonAccesVerifie;
}

/** Requête Express enrichie du contexte d'authentification (absent si anonyme). */
export interface RequeteAuthentifiee extends Request {
  auth?: AuthContext;
}
