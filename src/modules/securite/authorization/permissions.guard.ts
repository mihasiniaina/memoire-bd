import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { RequeteAuthentifiee } from '../../auth/auth.types.js';
import { PERMISSIONS_METADATA } from './require-permissions.decorator.js';

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(contexte: ExecutionContext): boolean {
    const permissions = this.reflector.getAllAndOverride<string[]>(
      PERMISSIONS_METADATA,
      [contexte.getHandler(), contexte.getClass()],
    );
    if (permissions === undefined || permissions.length === 0) return true;

    const requete = contexte
      .switchToHttp()
      .getRequest<RequeteAuthentifiee>();
    const authentification = requete.auth;
    if (authentification === undefined) {
      throw new UnauthorizedException('Authentification requise.');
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
