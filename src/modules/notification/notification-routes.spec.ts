import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants.js';
import { NOTIFIER_METADATA, SANS_NOTIFICATION_METADATA } from './notifier.decorator.js';

vi.hoisted(() => {
  process.env.NODE_ENV = 'development';
});

const MUTATIONS = new Set([
  RequestMethod.POST,
  RequestMethod.PUT,
  RequestMethod.PATCH,
  RequestMethod.DELETE,
]);

const controleurs = Object.values(
  import.meta.glob<Record<string, unknown>>('../**/*.controller.ts', { eager: true }),
).flatMap((module) =>
  Object.values(module).filter(
    (v): v is new (...a: never[]) => object =>
      typeof v === 'function' && Reflect.hasMetadata(PATH_METADATA, v),
  ),
);

function routesDeMutation() {
  return controleurs.flatMap((ctrl) =>
    Object.getOwnPropertyNames(ctrl.prototype).flatMap((nom) => {
      const handler = (ctrl.prototype as Record<string, unknown>)[nom];
      if (typeof handler !== 'function' || nom === 'constructor') return [];
      const methode = Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod | undefined;
      if (methode === undefined || !MUTATIONS.has(methode)) return [];
      return [
        {
          id: `${ctrl.name}.${nom}`,
          couverte:
            Reflect.hasMetadata(NOTIFIER_METADATA, handler) ||
            Reflect.hasMetadata(SANS_NOTIFICATION_METADATA, handler),
        },
      ];
    }),
  );
}

describe('couverture des notifications', () => {
  it('trouve les contrôleurs de l’application', () => {
    expect(controleurs.length).toBeGreaterThan(10);
  });

  it('chaque route de mutation porte @Notifier ou @SansNotification', () => {
    const manquantes = routesDeMutation()
      .filter((r) => !r.couverte)
      .map((r) => r.id);
    expect(manquantes).toEqual([]);
  });
});
