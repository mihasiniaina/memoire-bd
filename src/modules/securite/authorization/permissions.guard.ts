import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { RequeteAuthentifiee } from '../../auth/auth.types.js';
import { NiveauSuperAdmin } from '../../../generated/prisma/enums.js';
import { PERMISSIONS_METADATA } from './require-permissions.decorator.js';
import { SUPER_ADMIN_METADATA, type NiveauExige } from './reserve-super-admin.decorator.js';

/** Applique `@RequiertPermissions()` et `@ReserveSuperAdmin()`, posés sur la route ou le contrôleur. */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  /**
   * Laisse passer si rien n'est exigé ; sinon vérifie que l'utilisateur a le
   * titre demandé et possède toutes les permissions.
   *
   * @param contexte - Contexte d'exécution Nest.
   * @throws UnauthorizedException si la requête n'est pas authentifiée.
   * @throws ForbiddenException si le titre manque, ou en listant les permissions manquantes.
   */
  canActivate(contexte: ExecutionContext): boolean {
    const cibles = [contexte.getHandler(), contexte.getClass()];
    const permissions =
      this.reflector.getAllAndOverride<string[]>(PERMISSIONS_METADATA, cibles) ?? [];
    const niveau = this.reflector.getAllAndOverride<NiveauExige | undefined>(
      SUPER_ADMIN_METADATA,
      cibles,
    );
    if (permissions.length === 0 && niveau === undefined) return true;

    const requete = contexte
      .switchToHttp()
      .getRequest<RequeteAuthentifiee>();
    const authentification = requete.auth;
    if (authentification === undefined) {
      throw new UnauthorizedException('Authentification requise.');
    }

    const titre = authentification.utilisateur.superAdmin;
    if (niveau === 'PRINCIPAL' && titre !== NiveauSuperAdmin.PRINCIPAL) {
      throw new ForbiddenException('Action réservée au super admin principal.');
    }
    if (niveau === 'SUPER_ADMIN' && !titre) {
      throw new ForbiddenException(
        'Seul un super admin peut gérer les rôles, les groupes et les droits.',
      );
    }

    const manquantes = permissions.filter(
      (permission) =>
        !authentification.utilisateur.permissions.includes(permission),
    );
    if (manquantes.length > 0) {
      throw new ForbiddenException(
        `Permissions insuffisantes: ${manquantes.join(', ')}.`,
      );
    }
    return true;
  }
}
