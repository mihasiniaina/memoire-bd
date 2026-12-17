import { UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROUTE_PUBLIQUE } from '../decorators/route-publique.decorator.js';
import { SessionAuthGuard } from './session-auth.guard.js';

function contexte(auth: unknown, publique: boolean): { ctx: ExecutionContext; reflector: Reflector } {
  const reflector = new Reflector();
  vi.spyOn(reflector, 'getAllAndOverride').mockImplementation((cle) =>
    cle === ROUTE_PUBLIQUE ? publique : undefined,
  );
  const ctx = {
    getType: () => 'http',
    getHandler: () => undefined,
    getClass: () => undefined,
    switchToHttp: () => ({ getRequest: () => ({ auth }) }),
  } as unknown as ExecutionContext;
  return { ctx, reflector };
}

describe('SessionAuthGuard (verrou par défaut)', () => {
  it('refuse une route non publique sans session', () => {
    const { ctx, reflector } = contexte(undefined, false);
    expect(() => new SessionAuthGuard(reflector).canActivate(ctx)).toThrow(
      UnauthorizedException,
    );
  });

  it('laisse passer une route @RoutePublique sans session', () => {
    const { ctx, reflector } = contexte(undefined, true);
    expect(new SessionAuthGuard(reflector).canActivate(ctx)).toBe(true);
  });

  it('laisse passer une requête authentifiée', () => {
    const { ctx, reflector } = contexte({ utilisateur: { id: 1 } }, false);
    expect(new SessionAuthGuard(reflector).canActivate(ctx)).toBe(true);
  });
});
