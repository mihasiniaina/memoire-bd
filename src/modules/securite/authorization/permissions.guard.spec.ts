import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PermissionsGuard } from './permissions.guard.js';
import { RequiertPermissions } from './require-permissions.decorator.js';
import { ReserveSuperAdmin } from './reserve-super-admin.decorator.js';

class Routes {
  libre() {}
  @RequiertPermissions('agents.lire') permission() {}
  @ReserveSuperAdmin() droits() {}
  @ReserveSuperAdmin('PRINCIPAL') titre() {}
}

const passe = (route: keyof Routes, superAdmin: string | null, permissions: string[] = []) => {
  const contexte = {
    getHandler: () => Routes.prototype[route],
    getClass: () => Routes,
    switchToHttp: () => ({ getRequest: () => ({ auth: { utilisateur: { superAdmin, permissions } } }) }),
  } as unknown as ExecutionContext;
  try {
    return new PermissionsGuard(new Reflector()).canActivate(contexte);
  } catch (erreur) {
    return (erreur as Error).message;
  }
};

describe('PermissionsGuard', () => {
  it('une route réservée ne s’obtient par aucune permission', () => {
    expect(passe('droits', null, ['roles.modifier', 'utilisateurs.modifier'])).toMatch(/super admin/);
    expect(passe('droits', 'SIMPLE')).toBe(true);
    expect(passe('droits', 'PRINCIPAL')).toBe(true);
  });

  it('le titre ne se gère que par le principal', () => {
    expect(passe('titre', null)).toMatch(/principal/);
    expect(passe('titre', 'SIMPLE')).toMatch(/principal/);
    expect(passe('titre', 'PRINCIPAL')).toBe(true);
  });

  it('le titre ne remplace pas une permission métier', () => {
    expect(passe('permission', 'PRINCIPAL')).toMatch(/agents\.lire/);
    expect(passe('permission', null, ['agents.lire'])).toBe(true);
    expect(passe('libre', null)).toBe(true);
  });
});
