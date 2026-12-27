import { SetMetadata } from '@nestjs/common';

/** Clé de métadonnée lue par `PermissionsGuard`. */
export const SUPER_ADMIN_METADATA = 'securite:super-admin';

/** `SUPER_ADMIN` accepte les deux titres ; `PRINCIPAL` seulement le principal. */
export type NiveauExige = 'SUPER_ADMIN' | 'PRINCIPAL';

/** Réserve la route aux super admins : aucun rôle ni permission ne la donne. */
export const ReserveSuperAdmin = (niveau: NiveauExige = 'SUPER_ADMIN') =>
  SetMetadata(SUPER_ADMIN_METADATA, niveau);
