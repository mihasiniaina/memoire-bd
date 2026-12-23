import { KeycloakAdminError } from '../../auth/keycloak/keycloak-admin.service.js';
import { messageEchecEnvoi } from './invitations.service.js';

describe('messageEchecEnvoi (U2)', () => {
  it('500 de Keycloak : désigne le serveur d’envoi', () => {
    expect(messageEchecEnvoi(new KeycloakAdminError('Opération Keycloak Admin refusée (500).', 500))).toMatch(
      /serveur d’envoi \(SMTP\)/,
    );
  });

  it('délai dépassé', () => {
    const erreur = new Error('timeout');
    erreur.name = 'TimeoutError';
    expect(messageEchecEnvoi(erreur)).toBe('Keycloak n’a pas répondu à temps. Réessayez dans un instant.');
  });

  it('autre refus : message d’origine', () => {
    expect(messageEchecEnvoi(new KeycloakAdminError('Opération Keycloak Admin refusée (403).', 403))).toBe(
      'Opération Keycloak Admin refusée (403).',
    );
  });
});
