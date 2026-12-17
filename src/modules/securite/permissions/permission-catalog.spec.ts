import { CATALOGUE_PERMISSIONS } from './permission-catalog.js';
import { CODES_PERMISSIONS, estPermissionCode } from './permission-codes.js';

describe('Catalogue des permissions', () => {
  const codes = CATALOGUE_PERMISSIONS.map(({ code }) => code);

  it('déclare chaque code de PERMISSIONS exactement une fois', () => {
    expect(new Set(codes).size).toBe(codes.length);
    expect([...codes].sort()).toEqual([...CODES_PERMISSIONS].sort());
  });

  it("ne donne pas de permission aux tables techniques ni à l'ancien workflow", () => {
    expect(codes.some((code) => code.startsWith('personnes.'))).toBe(false);
    expect(codes).not.toContain('suppression.demander');
  });

  it('couvre la famille d’agent par son propre module', () => {
    expect(codes).toEqual(
      expect.arrayContaining([
        'familles_agents.lire',
        'familles_agents.creer',
        'familles_agents.modifier',
        'familles_agents.supprimer',
      ]),
    );
  });

  it('reconnaît les codes du catalogue et eux seuls', () => {
    expect(estPermissionCode('agents.lire')).toBe(true);
    expect(estPermissionCode('personnes.lire')).toBe(false);
  });
});
