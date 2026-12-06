import { SetMetadata } from '@nestjs/common';

export const PERMISSIONS_METADATA = 'securite:permissions';

/**
 * Exige que l'utilisateur authentifié possède toutes les permissions listées.
 * La garde associée doit être appliquée après `SessionAuthGuard`.
 */
export const RequiertPermissions = (...permissions: string[]) =>
  SetMetadata(PERMISSIONS_METADATA, permissions);
