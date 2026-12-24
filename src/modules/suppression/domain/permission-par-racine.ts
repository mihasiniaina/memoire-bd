import { PERMISSIONS, type PermissionCode } from '../../securite/permissions/permission-codes.js';
import type { RacineSuppression } from './graphe-suppression.js';

/**
 * Permission `<module>.supprimer` exigée pour demander la suppression d'un
 * élément, en plus de `suppression.creer` : le droit d'utiliser le workflow
 * ne donne pas le droit de supprimer n'importe quelle donnée.
 */
export const PERMISSION_SUPPRESSION_PAR_RACINE: Record<RacineSuppression, PermissionCode> = {
  agent: PERMISSIONS.agents.supprimer,
  conjoint: PERMISSIONS.famillesAgents.supprimer,
  enfant: PERMISSIONS.famillesAgents.supprimer,
  attestation: PERMISSIONS.attestations.supprimer,
  prestataire: PERMISSIONS.prestataires.supprimer,
  prestation: PERMISSIONS.prestations.supprimer,
  lieu: PERMISSIONS.lieux.supprimer,
  categoriePrestataire: PERMISSIONS.categories.supprimer,
  categorieAgent: PERMISSIONS.categories.supprimer,
  agence: PERMISSIONS.structures.supprimer,
  direction: PERMISSIONS.structures.supprimer,
  service: PERMISSIONS.structures.supprimer,
};
