import { ForbiddenException } from '@nestjs/common';
import type { Prisma } from '../../../generated/prisma/client.js';
import { NiveauSuperAdmin } from '../../../generated/prisma/enums.js';
import type { PermissionCode } from '../permissions/permission-codes.js';

/**
 * Permissions données par le titre de super admin, sans aucun rôle : gérer les
 * comptes et consulter les droits. Aucune donnée métier : celles-ci passent
 * toujours par un rôle.
 */
export const PERMISSIONS_SUPER_ADMIN: readonly PermissionCode[] = [
  'utilisateurs.lire',
  'utilisateurs.inviter',
  'utilisateurs.modifier',
  'utilisateurs.supprimer',
  'roles.lire',
  'groupes.lire',
  'permissions.lire',
  'invitations.lire',
  'notifications.securite',
];

/** Utilisateur qui agit, avec son titre. */
export interface Acteur {
  id: number;
  superAdmin: NiveauSuperAdmin | null;
}

/**
 * Protège les comptes des super admins : seul le principal agit dessus.
 *
 * @param options.soiMeme - Vrai si un super admin peut faire l'action sur son propre compte.
 * @throws ForbiddenException si le compte est protégé.
 */
export function verifierCompteProtege(
  acteur: Acteur,
  cible: Acteur,
  options: { soiMeme?: boolean } = {},
): void {
  if (cible.superAdmin === null || acteur.superAdmin === NiveauSuperAdmin.PRINCIPAL) return;
  if (options.soiMeme && acteur.superAdmin !== null && acteur.id === cible.id) return;
  throw new ForbiddenException(
    'Seul le super admin principal peut agir sur le compte d’un super admin.',
  );
}

/** Résultat de `designerPrincipal`. */
export type DesignationPrincipal = 'designe' | 'deja_principal' | 'autre_principal';

/**
 * Désigne le super admin principal depuis le script d'installation.
 *
 * @param reprendre - Vrai pour remplacer le principal en place (il devient super
 * admin simple) : secours si cette personne n'est plus joignable.
 */
export async function designerPrincipal(
  tx: Prisma.TransactionClient,
  utilisateurId: number,
  reprendre = false,
): Promise<DesignationPrincipal> {
  const actuel = await tx.utilisateur.findFirst({
    where: { superAdmin: NiveauSuperAdmin.PRINCIPAL },
    select: { id: true },
  });
  if (actuel?.id === utilisateurId) return 'deja_principal';
  if (actuel !== null) {
    if (!reprendre) return 'autre_principal';
    await tx.utilisateur.update({
      where: { id: actuel.id },
      data: { superAdmin: NiveauSuperAdmin.SIMPLE },
    });
  }
  await tx.utilisateur.update({
    where: { id: utilisateurId },
    data: { superAdmin: NiveauSuperAdmin.PRINCIPAL },
  });
  return 'designe';
}
