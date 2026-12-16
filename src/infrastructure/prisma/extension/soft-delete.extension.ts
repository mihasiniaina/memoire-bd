import { AsyncLocalStorage } from 'node:async_hooks';
import { Prisma, type PrismaClient } from '../../../generated/prisma/client.js';
import {SuppressionStatut } from '../../../generated/prisma/enums.js';
import {
  DeletionNotPendingError,
  DeletionValidationRequiredError,
  EntityPendingDeletionError,
  HardDeleteForbiddenError,
  ParentUnavailableError,
} from '../../../common/errors/soft-delete.errors.js';

export type SoftDeleteOperation = 'find' | 'create' | 'update' | 'delete';

/** Foreign key towards a parent that is itself soft-deletable. */
export interface SoftDeleteParentRef {
  champ: string;
  /** Delegate name of the parent model (camelCase). */
  parent: string;
  cleParent: string;
}

export interface SoftDeleteConfig {
  operations: readonly SoftDeleteOperation[];
  models?: readonly Prisma.ModelName[];
  /** Primary key per delegate name, to find a row's deletion request. */
  cles?: Readonly<Record<string, string>>;
  /** Parent references per delegate name, checked on create and update. */
  parents?: Readonly<Partial<Record<string, readonly SoftDeleteParentRef[]>>>;
}

export const deletionValidationContext = new AsyncLocalStorage<boolean>();
const internalQueryContext = new AsyncLocalStorage<boolean>();

/**
 * Runs `fn` with the soft-delete filters and guards switched off, so the
 * deletion-request engine can read and move rows whatever their status.
 * `fn` must await its queries itself: Prisma promises are lazy and would
 * otherwise start outside this context.
 */
export function sansFiltreSuppression<T>(fn: () => Promise<T>): Promise<T> {
  return internalQueryContext.run(true, fn);
}

const SOFT_DELETE_FIELD = 'suppressionStatut';

const modelsWithSoftDelete = Object.values(Prisma.ModelName).filter((name) => {
  const fields = (Prisma as any)[`${name}ScalarFieldEnum`];
  return !!fields && SOFT_DELETE_FIELD in fields;
});

const OPERATION_GROUP: Record<string, SoftDeleteOperation> = {
  findUnique: 'find',
  findUniqueOrThrow: 'find',
  findFirst: 'find',
  findFirstOrThrow: 'find',
  findMany: 'find',
  count: 'find',
  aggregate: 'find',
  groupBy: 'find',
  create: 'create',
  createMany: 'create',
  createManyAndReturn: 'create',
  update: 'update',
  updateMany: 'update',
  updateManyAndReturn: 'update',
  upsert: 'update',
};

const LIST_READS = new Set(['findMany', 'count', 'aggregate', 'groupBy']);
const BULK_WRITES = new Set(['updateMany', 'updateManyAndReturn']);

/** Only active rows are visible: pending and deleted rows are hidden. */
const ACTIVE = { suppressionStatut: null };

/** Normalizes optional Prisma conditions before composing an AND expression. */
const asArray = (v: unknown): unknown[] =>
  v == null ? [] : Array.isArray(v) ? v : [v];

/** Adds the active-row predicate without replacing caller filters. */
const withActive = (where?: Record<string, any>) => ({
  ...where,
  AND: [...asArray(where?.AND), ACTIVE],
});

const delegateName = (model: string) =>
  model.charAt(0).toLowerCase() + model.slice(1);

const isNotFound = (e: unknown): boolean =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2025';

/** Centralizes the hard-delete prohibition for models managed by this extension. */
function throwHardDeleteForbidden(model: string): never {
  throw new HardDeleteForbiddenError(model);
}

/**
 * Installs model actions and query filters that treat pending/rejected records
 * consistently while preventing hard deletes and unauthorized validation.
 */
export function createSoftDeleteExtension(
  base: PrismaClient,
  config: SoftDeleteConfig,
) {
  const models = new Set<string>(
    config.models
      ? modelsWithSoftDelete.filter((m) => config.models!.includes(m))
      : modelsWithSoftDelete,
  );
  const blocked = new Set<SoftDeleteOperation>(config.operations);

  const raw = (model: string): any => (base as any)[delegateName(model)];

  // A wildcard delete action that forwards unmanaged models through $parent
  // re-enters this extension; install the hard-delete guard only where needed.
  //
  // These model-level guards only apply when the extended client is used
  // directly. PrismaService flattens it with `Object.assign`, which drops them,
  // so the effective guard lives in `$allOperations` below.
  const forbidHardDelete = async function (this: any) {
    const ctx = Prisma.getExtensionContext(this) as any;
    throwHardDeleteForbidden(ctx.$name);
  };
  const hardDeleteModelExtensions: Record<string, any> = Object.fromEntries(
    [...models].map((model) => [
      model,
      {
        delete: forbidHardDelete,
        deleteMany: forbidHardDelete,
      },
    ]),
  );

  /** Active deletion request holding the given row, if any. */
  async function pendingRequestOf(
    model: string,
    row: Record<string, any>,
  ): Promise<number | null> {
    const cle = config.cles?.[delegateName(model)];
    if (!cle || row[cle] === undefined) return null;
    const element = await raw('ElementDemandeSuppression').findFirst({
      where: {
        modele: delegateName(model),
        identifiant: String(row[cle]),
        active: true,
      },
      select: { demandeId: true },
    });
    return element?.demandeId ?? null;
  }

  /**
   * A singular read or write found nothing among active rows: if the target
   * is pending deletion, say so (409) instead of answering "not found".
   * Deleted rows are simply missing.
   *
   * IMPORTANT: Prisma promises are lazy (the query starts only when `.then()` is
   * called). The `await` must therefore happen INSIDE `run()`, otherwise the
   * query runs outside the AsyncLocalStorage context and `$allOperations` does
   * not recognize it as an internal call, causing infinite recursion.
   */
  async function assertNotPending(model: string, where?: Record<string, any>) {
    if (!where) return;
    await internalQueryContext.run(true, async () => {
      const pending = await raw(model).findFirst({
        where: { AND: [where, { suppressionStatut: SuppressionStatut.EN_ATTENTE }] },
      });
      if (pending) {
        throw new EntityPendingDeletionError(
          model,
          await pendingRequestOf(model, pending),
        );
      }
    });
  }

  /**
   * Refuses to create or attach a row under a pending or deleted parent. On a
   * single update, an unchanged reference is not re-checked: editing an agent
   * whose service is pending deletion stays possible.
   */
  async function assertParentsAvailable(
    model: string,
    data: any,
    where?: Record<string, any>,
  ) {
    const refs = config.parents?.[delegateName(model)];
    if (!refs || !data || typeof data !== 'object') return;
    await internalQueryContext.run(true, async () => {
      const current = where ? await raw(model).findFirst({ where }) : null;
      for (const ref of refs) {
        const value = data[ref.champ];
        const next = value && typeof value === 'object' ? value.set : value;
        if (next === undefined || next === null) continue;
        if (current && current[ref.champ] === next) continue;
        const parentModel =
          ref.parent.charAt(0).toUpperCase() + ref.parent.slice(1);
        const parent = await raw(parentModel).findFirst({
          where: { [ref.cleParent]: next },
        });
        if (!parent || parent.suppressionStatut == null) continue;
        throw new ParentUnavailableError(
          model,
          parentModel,
          parent.suppressionStatut === SuppressionStatut.EN_ATTENTE
            ? await pendingRequestOf(parentModel, parent)
            : null,
        );
      }
    });
  }

  function guardStatus(model: string, data: any) {
    if (!data) return;
    const value = data.suppressionStatut;
    const next = value && typeof value === 'object' ? value.set : value;
    if (
      next === SuppressionStatut.REJETE &&
      !deletionValidationContext.getStore()
    ) {
      throw new DeletionValidationRequiredError(model);
    }
  }

  return base.$extends({
    name: 'soft-delete',

    model: {
      $allModels: {
        /** Marks only currently active records as pending deletion. */
        async requestDeletion(this: any, where: Record<string, any>) {
          const ctx = Prisma.getExtensionContext(this) as any;
          const model: string = ctx.$name;

          if (!models.has(model)) {
            throw new Error(
              `requestDeletion is unavailable: ${model} has no ${SOFT_DELETE_FIELD} field`,
            );
          }
          if (!where || Object.keys(where).length === 0) {
            throw new Error('requestDeletion requires a where condition');
          }

          return ctx.updateMany({
            where: {
              AND: [where, { suppressionStatut: null }],
            },
            data: { suppressionStatut: SuppressionStatut.EN_ATTENTE },
          });
        },

        /** Confirms a pending request and marks it rejected inside a validation context. */
        async validateDeletion(this: any, where: Record<string, any>) {
          const ctx = Prisma.getExtensionContext(this) as any;
          const model: string = ctx.$name;

          if (!models.has(model)) {
            throw new Error(
              `validateDeletion is unavailable: ${model} has no ${SOFT_DELETE_FIELD} field`,
            );
          }
          if (!where || Object.keys(where).length === 0) {
            throw new Error('validateDeletion requires a where condition');
          }

          const pending = await ctx.findFirst({
            where: {
              AND: [where, { suppressionStatut: SuppressionStatut.EN_ATTENTE }],
            },
            select: { suppressionStatut: true },
          });

          if (!pending) {
            throw new DeletionNotPendingError(model);
          }

          return deletionValidationContext.run(true, async () => {
            return await ctx.updateMany({
              where: {
                AND: [
                  where,
                  { suppressionStatut: SuppressionStatut.EN_ATTENTE },
                ],
              },
              data: { suppressionStatut: SuppressionStatut.REJETE },
            });
          });
        },

        /**
         * Refuses a pending deletion request. Only EN_ATTENTE records are
         * reverted: a validated deletion (REJETE) cannot be restored here.
         */
        async rejectDeletion(this: any, where: Record<string, any>) {
          const ctx = Prisma.getExtensionContext(this) as any;
          const model: string = ctx.$name;

          if (!models.has(model)) {
            throw new Error(
              `rejectDeletion is unavailable: ${model} has no ${SOFT_DELETE_FIELD} field`,
            );
          }
          if (!where || Object.keys(where).length === 0) {
            throw new Error('rejectDeletion requires a where condition');
          }

          return ctx.updateMany({
            where: {
              AND: [where, { suppressionStatut: SuppressionStatut.EN_ATTENTE }],
            },
            data: { suppressionStatut: null },
          });
        },
      },
      ...hardDeleteModelExtensions,
    },

    // ---------- filters and guards for other operations ----------
    query: {
      $allModels: {
        /**
         * Adds active-record filters and status guards, then distinguishes a
         * rejected record from a genuinely missing one for singular reads/writes.
         */
        async $allOperations({ model, operation, args, query }: any) {
          // Internal query (assertNotRejected): skip filters and run it as-is.
          if (internalQueryContext.getStore()) return query(args);
          if (!models.has(model)) return query(args);

          // Hard deletes are forbidden for managed models. This is the guard
          // that actually runs at runtime: model-level overrides do not survive
          // the `Object.assign` flattening done in PrismaService.
          if (operation === 'delete' || operation === 'deleteMany') {
            return throwHardDeleteForbidden(model);
          }

          const a = args as Record<string, any>;

          const group = OPERATION_GROUP[operation];
          if (!group || !blocked.has(group)) return query(args);

          // --- find ---
          if (group === 'find') {
            if (LIST_READS.has(operation)) {
              return query({ ...a, where: withActive(a.where) });
            }
            let notFound: unknown;
            try {
              const result = await query({ ...a, where: withActive(a.where) });
              if (result !== null) return result;
            } catch (e) {
              if (!isNotFound(e)) throw e;
              notFound = e;
            }
            await assertNotPending(model, a.where);
            if (notFound) throw notFound;
            return null;
          }

          // --- create ---
          if (group === 'create') {
            for (const r of asArray(a.data)) {
              guardStatus(model, r);
              await assertParentsAvailable(model, r);
            }
            return query(args);
          }

          // --- update ---
          for (const r of [a.data, a.create, a.update].filter(Boolean)) {
            guardStatus(model, r);
            await assertParentsAvailable(
              model,
              r,
              BULK_WRITES.has(operation) || r === a.create ? undefined : a.where,
            );
          }

          if (BULK_WRITES.has(operation)) {
            return query({ ...a, where: withActive(a.where) });
          }
          await assertNotPending(model, a.where);
          return query({ ...a, where: withActive(a.where) });
        },
      },
    },
  });
}
