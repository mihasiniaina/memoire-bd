import { Injectable } from '@nestjs/common';
import type { UtilisateurAuthentifie } from '../../auth/auth.types.js';
import { PERMISSIONS_SUPER_ADMIN } from './super-admin.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';

const UTILISATEUR_AUTHENTIFIE_SELECT = {
  id: true,
  keycloakId: true,
  email: true,
  nom: true,
  actif: true,
  superAdmin: true,
  roles: {
    where: { role: { actif: true } },
    select: {
      role: {
        select: {
          id: true,
          code: true,
          nom: true,
          permissions: {
            select: { permission: { select: { code: true } } },
          },
        },
      },
    },
  },
  groupes: {
    where: { groupe: { actif: true } },
    select: {
      groupe: {
        select: {
          id: true,
          code: true,
          nom: true,
          type: true,
          roles: {
            where: { role: { actif: true } },
            select: {
              role: {
                select: {
                  permissions: {
                    select: { permission: { select: { code: true } } },
                  },
                },
              },
            },
          },
        },
      },
    },
  },
} as const;

/** Calcule les permissions effectives des utilisateurs à partir de leurs rôles et groupes. */
@Injectable()
export class AuthorizationService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Charge l'utilisateur et calcule l'union de ses permissions directes et
   * héritées de ses groupes, plus celles du titre de super admin. Les rôles et
   * groupes désactivés sont ignorés.
   */
  async chargerUtilisateurAuthentifie(
    utilisateurId: number,
  ): Promise<UtilisateurAuthentifie | null> {
    const utilisateur = await this.prisma.utilisateur.findUnique({
      where: { id: utilisateurId },
      select: UTILISATEUR_AUTHENTIFIE_SELECT,
    });
    if (utilisateur === null) return null;

    const permissions = new Set<string>(
      utilisateur.superAdmin === null ? [] : PERMISSIONS_SUPER_ADMIN,
    );
    for (const { role } of utilisateur.roles) {
      for (const { permission } of role.permissions) {
        permissions.add(permission.code);
      }
    }
    for (const { groupe } of utilisateur.groupes) {
      for (const { role } of groupe.roles) {
        for (const { permission } of role.permissions) {
          permissions.add(permission.code);
        }
      }
    }

    return {
      id: utilisateur.id,
      keycloakId: utilisateur.keycloakId,
      email: utilisateur.email,
      nom: utilisateur.nom,
      actif: utilisateur.actif,
      superAdmin: utilisateur.superAdmin,
      roles: utilisateur.roles.map(({ role }) => ({
        id: role.id,
        code: role.code,
        nom: role.nom,
      })),
      groupes: utilisateur.groupes.map(({ groupe }) => ({
        id: groupe.id,
        code: groupe.code,
        nom: groupe.nom,
        type: groupe.type,
      })),
      permissions: [...permissions].sort(),
    };
  }

  /** Vérifie que l'utilisateur possède toutes les permissions demandées. */
  async possedePermissions(
    utilisateurId: number,
    codes: readonly string[],
  ): Promise<boolean> {
    const utilisateur = await this.chargerUtilisateurAuthentifie(utilisateurId);
    if (utilisateur === null || !utilisateur.actif) return false;
    return codes.every((code) => utilisateur.permissions.includes(code));
  }
}
