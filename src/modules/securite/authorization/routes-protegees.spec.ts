import 'reflect-metadata';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { RequestMethod, type Type } from '@nestjs/common';
import { ROUTE_PUBLIQUE } from '../../auth/decorators/route-publique.decorator.js';
import { AuthController } from '../../auth/auth.controller.js';
import { AgentController } from '../../agent/agent.controller.js';
import { AgentFamilyController } from '../../agent-family/agent-family.controller.js';
import { AttestationController } from '../../attestation/attestation.controller.js';
import { BeneficiaryController } from '../../beneficiary/beneficiary.controller.js';
import { ProviderController } from '../../provider/provider.controller.js';
import { AgentCategoryController } from '../../agent-category/agent-category.controller.js';
import { ProviderCategoryController } from '../../provider-category/provider-category.controller.js';
import { LieuController } from '../../location/location.controller.js';
import { StructureOrganisationnelleController } from '../../organizational-structure/organizational-structure.controller.js';
import { DemandeSuppressionController } from '../../suppression/demande-suppression.controller.js';
import { GroupesController } from '../groupes/groupes.controller.js';
import { RolesController } from '../roles/roles.controller.js';
import { UtilisateurController } from '../../utilisateur/utilisateur.controller.js';
import { SUPER_ADMIN_METADATA } from './reserve-super-admin.decorator.js';
import { PERMISSIONS_METADATA } from './require-permissions.decorator.js';

type Route = { methode: RequestMethod; chemin: string; permissions?: string[]; niveau?: string; publique: boolean };

function routes(controleur: Type): Route[] {
  const prototype = controleur.prototype as Record<string, unknown>;
  return Object.getOwnPropertyNames(prototype)
    .map((nom) => prototype[nom])
    .filter((handler): handler is object => typeof handler === 'function')
    .filter((handler) => Reflect.getMetadata(METHOD_METADATA, handler) !== undefined)
    .map((handler) => ({
      methode: Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod,
      chemin: String(Reflect.getMetadata(PATH_METADATA, handler)),
      permissions: (Reflect.getMetadata(PERMISSIONS_METADATA, handler) ??
        Reflect.getMetadata(PERMISSIONS_METADATA, controleur)) as string[] | undefined,
      niveau: Reflect.getMetadata(SUPER_ADMIN_METADATA, handler) as string | undefined,
      publique: Reflect.getMetadata(ROUTE_PUBLIQUE, handler) === true,
    }));
}

const METIER = [
  AgentController,
  AgentFamilyController,
  AttestationController,
  BeneficiaryController,
  ProviderController,
  DemandeSuppressionController,
];
const REFERENTIELS = [
  AgentCategoryController,
  ProviderCategoryController,
  LieuController,
  StructureOrganisationnelleController,
];

describe('Protection des routes', () => {
  it.each(METIER.map((c) => [c.name, c] as const))(
    '%s : chaque route exige une permission',
    (_nom, controleur) => {
      const sansPermission = routes(controleur).filter((r) => !r.permissions?.length);
      expect(sansPermission).toEqual([]);
    },
  );

  it.each(REFERENTIELS.map((c) => [c.name, c] as const))(
    '%s : lectures ouvertes aux connectés, écritures protégées',
    (_nom, controleur) => {
      for (const route of routes(controleur)) {
        if (route.methode === RequestMethod.GET) expect(route.permissions).toBeUndefined();
        else expect(route.permissions?.length).toBeGreaterThan(0);
      }
    },
  );

  it.each([RolesController, GroupesController].map((c) => [c.name, c] as const))(
    '%s : lecture par permission, écriture réservée aux super admins',
    (_nom, controleur) => {
      for (const route of routes(controleur)) {
        if (route.methode === RequestMethod.GET) expect(route.permissions?.length).toBeGreaterThan(0);
        else expect(route.niveau).toBe('SUPER_ADMIN');
      }
    },
  );

  it('UtilisateurController : droits réservés aux super admins, titre au principal', () => {
    const toutes = routes(UtilisateurController);
    expect(toutes.filter((r) => !r.permissions?.length && !r.niveau)).toEqual([]);
    const reservees = (niveau: string) =>
      toutes.filter((r) => r.niveau === niveau).map((r) => r.chemin).sort();
    expect(reservees('SUPER_ADMIN')).toEqual([':id/groupes', ':id/roles']);
    expect(reservees('PRINCIPAL')).toEqual([
      ':id/super-admin/nommer',
      ':id/super-admin/retirer',
      ':id/super-admin/transmettre',
    ]);
  });

  it('seules les routes de démarrage OIDC sont publiques', () => {
    const publiques = routes(AuthController)
      .filter((r) => r.publique)
      .map((r) => r.chemin)
      .sort();
    expect(publiques).toEqual(['callback', 'connexion', 'connexion-url', 'registration/complete']);
  });
});
