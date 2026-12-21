import { Logger } from '@nestjs/common';
import {
  isPrismaError,
  translatePrismaError,
} from '../errors/prisma-error.translator.js';

const logger = new Logger('HandlePrismaErrors');

/** Options du décorateur de méthode {@link HandlePrismaError}. */
export interface HandlePrismaErrorsOptions {
  /** Nom de l'entité dans les messages d'erreur ; déduit du nom de la classe sinon. */
  entity?: string;
}

/** Options du décorateur de classe {@link HandlePrismaErrors}. */
export interface HandlePrismaErrorsClassOptions extends HandlePrismaErrorsOptions {
  /** Méthodes à ne pas envelopper (helpers de mapping, par exemple). */
  exclude?: string[];
}

const WRAPPED = Symbol.for('cem.handlePrismaErrors.wrapped');

type AnyFunction = (this: object, ...args: unknown[]) => unknown;

/** Déduit le nom d'entité affiché (« AgentRepository » → « Agent ») sauf s'il est fourni explicitement. */
function resolveEntity(className: string, explicit?: string): string {
  if (explicit) return explicit;
  return className.replace(/Repository$/, '') || className;
}

/** Détecte les objets « thenable » pour traduire aussi bien les erreurs synchrones qu'asynchrones. */
function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { then?: unknown }).then === 'function'
  );
}

/**
 * Enveloppe une méthode en conservant son `this` et traduit les erreurs Prisma,
 * qu'elles soient levées de façon synchrone ou via une promesse rejetée.
 * Les erreurs Prisma sont journalisées avant traduction.
 *
 * @param original - Méthode d'origine.
 * @param getEntity - Fournit le nom d'entité à partir de l'instance appelante.
 * @returns La méthode enveloppée, marquée pour éviter un double enveloppement.
 */
function wrap(
  original: AnyFunction,
  getEntity: (self: object) => string,
): AnyFunction {
  const translate = (error: unknown, self: object): unknown => {
    if (isPrismaError(error)) {
      const entity = getEntity(self);
      const method = original.name || 'anonymous';
      const details =
        error instanceof Error
          ? `${error.name}: ${error.message}`
          : String(error);
      logger.error(
        `Prisma error in ${entity}.${method}: ${details}`,
        error instanceof Error ? error.stack : undefined,
      );
    }
    return translatePrismaError(error, getEntity(self));
  };

  const wrapped = function (this: object, ...args: unknown[]): unknown {
    try {
      const result = original.apply(this, args);
      if (isPromiseLike(result)) {
        return Promise.resolve(result).catch((error: unknown) => {
          throw translate(error, this);
        });
      }
      return result;
    } catch (error) {
      throw translate(error, this);
    }
  };

  Object.defineProperty(wrapped, 'name', { value: original.name });
  Object.defineProperty(wrapped, WRAPPED, { value: true });
  return wrapped;
}

/** Indique si la méthode est déjà enveloppée, pour que le décorateur reste idempotent. */
function isWrapped(fn: AnyFunction): boolean {
  return (fn as unknown as Record<symbol, unknown>)[WRAPPED] === true;
}

/**
 * Décorateur de classe : traduit les erreurs Prisma de toutes les méthodes
 * en erreurs applicatives ({@link translatePrismaError}).
 *
 * @param options - Nom d'entité et méthodes à exclure.
 */
export function HandlePrismaErrors(
  options: HandlePrismaErrorsClassOptions = {},
): ClassDecorator {
  const exclude = new Set(options.exclude ?? []);

  return (target) => {
    const entity = resolveEntity(target.name, options.entity);
    const prototype = target.prototype as Record<string, unknown>;

    for (const name of Object.getOwnPropertyNames(prototype)) {
      if (name === 'constructor' || exclude.has(name)) continue;

      const descriptor = Object.getOwnPropertyDescriptor(prototype, name);
      if (!descriptor || typeof descriptor.value !== 'function') continue;

      const original = descriptor.value as AnyFunction;
      if (isWrapped(original)) continue;

      Object.defineProperty(prototype, name, {
        ...descriptor,
        value: wrap(original, () => entity),
      });
    }
  };
}

/**
 * Décorateur de méthode : même traduction d'erreurs que {@link HandlePrismaErrors},
 * pour une seule méthode.
 *
 * @param options - Nom d'entité à utiliser dans les messages.
 */
export function HandlePrismaError(
  options: HandlePrismaErrorsOptions = {},
): MethodDecorator {
  return (_target, _propertyKey, descriptor) => {
    const original = descriptor.value as unknown;
    if (typeof original !== 'function' || isWrapped(original as AnyFunction)) {
      return descriptor;
    }

    descriptor.value = wrap(original as AnyFunction, (self) =>
      resolveEntity(self.constructor.name, options.entity),
    ) as typeof descriptor.value;

    return descriptor;
  };
}
