import { ACTION_METIER_METADATA } from '../../infrastructure/journalisation/action-metier.decorator.js';
import { AuthController } from './auth.controller.js';

describe('AuthController', () => {
  it('écrit un libellé métier dans le journal à la première connexion', () => {
    const route = AuthController.prototype.callback;
    expect(Reflect.getMetadata(ACTION_METIER_METADATA, route)).toBe('Connexion à l’application');
    // La documentation de l'API garde son résumé technique.
    expect(Reflect.getMetadata('swagger/apiOperation', route).summary).toContain('OIDC');
  });
});
