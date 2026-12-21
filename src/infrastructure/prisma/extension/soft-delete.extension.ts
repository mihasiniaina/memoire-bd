import { AsyncLocalStorage } from 'node:async_hooks';
import { Prisma, type PrismaClient } from '../../../generated/prisma/client.js';
import { SuppressionStatut } from '../../../generated/prisma/enums.js';
import {
  DeletionValidationRequiredError,
  EntityPendingDeletionError,
  HardDeleteForbiddenError,
  ParentUnavailableError,
} from '../../../common/errors/soft-delete.errors.js';

/** Familles d'opérations Prisma auxquelles s'applique la suppression logique. */
export type SoftDeleteOperation = 'find' | 'create' | 'update' | 'delete';

/** Clé étrangère vers un parent lui-même soumis à la suppression logique. */
export interface SoftDeleteParentRef {
  champ: string;
  /** Nom du délégué du modèle parent (camelCase). */
  parent: string;
  cleParent: string;
}

/** Configuration de l'extension de suppression logique. */
export interface SoftDeleteConfig {
  operations: readonly SoftDeleteOperation[];
  models?: readonly Prisma.ModelName[];
  /** Clé primaire par nom de délégué, pour retrouver la demande d'une ligne. */
  cles?: Readonly<Record<string, string>>;
  /** Références parentes par nom de délégué, vérifiées à la création et à la modification. */
  parents?: Readonly<Partial<Record<string, readonly SoftDeleteParentRef[]>>>;
}

const internalQueryContext = new AsyncLocalStorage<boolean>();

/**
 * Exécute `fn` sans les filtres ni les gardes de suppression logique, pour que
 * le moteur des demandes de suppression lise et déplace les lignes quel que soit
 * leur statut. `fn` doit attendre ses requêtes lui-même : les promesses Prisma
 * sont paresseuses et démarreraient sinon hors de ce contexte.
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

/** Seules les lignes actives sont visibles : celles en attente ou supprimées sont masquées. */
const ACTIVE = { suppressionStatut: null };

/** Normalise une condition Prisma facultative en tableau, avant de composer un AND. */
const asArray = (v: unknown): unknown[] =>
  v == null ? [] : Array.isArray(v) ? v : [v];

/** Ajoute le filtre des lignes actives sans remplacer les filtres de l'appelant. */
const withActive = (where?: Record<string, any>) => ({
  ...where,
  AND: [...asArray(where?.AND), ACTIVE],
});

/**
 * Arguments de relation acceptés seulement par une relation multiple : si l'un
 * d'eux est présent, le filtre des lignes actives peut aller dans la requête.
 */
const LIST_ONLY_KEYS = [
  'where',
  'orderBy',
  'take',
  'skip',
  'cursor',
  'distinct',
];

/** Manière de nettoyer une relation chargée, une fois la requête terminée. */
type RelationScope = {
  /** Le modèle cible est soumis à la suppression logique : les lignes masquées sont retirées. */
  managed: boolean;
  /** `suppressionStatut` a été ajouté à la sélection et doit être retiré. */
  injected: boolean;
  nested: Map<string, RelationScope>;
};

/** Indique si la valeur est un objet simple (ni tableau, ni null). */
const isPlainObject = (v: unknown): v is Record<string, any> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Nom du délégué Prisma d'un modèle (première lettre en minuscule). */
const delegateName = (model: string) =>
  model.charAt(0).toLowerCase() + model.slice(1);

/** Indique si l'erreur est un « enregistrement introuvable » Prisma (P2025). */
const isNotFound = (e: unknown): boolean =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2025';

/** Centralise l'interdiction de suppression physique pour les modèles gérés par cette extension. */
function throwHardDeleteForbidden(model: string): never {
  throw new HardDeleteForbiddenError(model);
}

/**
 * Installe les filtres de requêtes qui traitent de façon cohérente les lignes en
 * attente ou supprimées, tout en interdisant la suppression physique et l'écriture
 * directe du statut de suppression.
 *
 * @param base - Client Prisma de base, utilisé pour les requêtes internes.
 * @param config - Opérations filtrées, modèles, clés et références parentes.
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

  /** Relation fields per model: field name to target model. */
  const relations = new Map<string, Map<string, string>>();
  const dataModel = (base as any)._runtimeDataModel?.models ?? {};
  for (const [name, definition] of Object.entries<any>(dataModel)) {
    const fields = new Map<string, string>();
    for (const field of definition.fields ?? []) {
      if (field.kind === 'object') fields.set(field.name, field.type);
    }
    relations.set(name, fields);
  }

  /**
   * Masque les lignes en attente ou supprimées dans les relations chargées (S4).
   * Prisma n'applique aucune extension aux lectures imbriquées, donc la sélection
   * est réécrite : une relation multiple avec des arguments de liste reçoit le
   * filtre en SQL (la pagination reste exacte) ; les autres relations sont
   * nettoyées après la requête.
   */
  function scopeSelection(
    model: string,
    selection: Record<string, any>,
  ): { selection: Record<string, any>; scopes: Map<string, RelationScope> } {
    const fields = relations.get(model);
    const scopes = new Map<string, RelationScope>();
    if (!fields) return { selection, scopes };
    const next: Record<string, any> = { ...selection };
    for (const [key, value] of Object.entries(selection)) {
      const target = fields.get(key);
      if (!target || !value) continue;
      const managed = models.has(target);
      let relationArgs: Record<string, any> = isPlainObject(value)
        ? { ...value }
        : {};
      let injected = false;
      let nested = new Map<string, RelationScope>();

      if (managed && LIST_ONLY_KEYS.some((k) => k in relationArgs)) {
        relationArgs.where = withActive(relationArgs.where);
      }
      if (isPlainObject(relationArgs.select)) {
        const scoped = scopeSelection(target, relationArgs.select);
        relationArgs.select = scoped.selection;
        nested = scoped.scopes;
        if (managed && !relationArgs.select[SOFT_DELETE_FIELD]) {
          relationArgs.select[SOFT_DELETE_FIELD] = true;
          injected = true;
        }
      } else if (isPlainObject(relationArgs.include)) {
        const scoped = scopeSelection(target, relationArgs.include);
        relationArgs.include = scoped.selection;
        nested = scoped.scopes;
      }
      if (!managed && nested.size === 0) continue;

      const untouched = value === true && relationArgs.where === undefined;
      if (!untouched) next[key] = relationArgs;
      scopes.set(key, { managed, injected, nested });
    }
    return { selection: next, scopes };
  }

  /** Retire des relations chargées les lignes masquées, récursivement ; modifie la ligne sur place. */
  function cleanRow(row: any, scopes: Map<string, RelationScope>): any {
    if (!isPlainObject(row)) return row;
    for (const [key, scope] of scopes) {
      if (!(key in row)) continue;
      const value = row[key];
      if (Array.isArray(value)) {
        row[key] = value
          .filter((item) => !scope.managed || item?.[SOFT_DELETE_FIELD] == null)
          .map((item) => cleanChild(item, scope));
      } else if (isPlainObject(value)) {
        row[key] =
          scope.managed && value[SOFT_DELETE_FIELD] != null
            ? null
            : cleanChild(value, scope);
      }
    }
    return row;
  }

  /** Nettoie une ligne liée et retire `suppressionStatut` s'il a été ajouté à la sélection. */
  function cleanChild(item: any, scope: RelationScope): any {
    cleanRow(item, scope.nested);
    if (scope.injected && isPlainObject(item)) delete item[SOFT_DELETE_FIELD];
    return item;
  }

  /** Réécrit l'`include` ou le `select` de la requête et renvoie la fonction de nettoyage du résultat ; `null` sans relation concernée. */
  function scopeArgs(model: string, args: any) {
    if (!isPlainObject(args)) return null;
    const key = isPlainObject(args.include)
      ? 'include'
      : isPlainObject(args.select)
        ? 'select'
        : null;
    if (!key) return null;
    const scoped = scopeSelection(model, args[key]);
    if (scoped.scopes.size === 0) return null;
    return {
      args: { ...args, [key]: scoped.selection },
      clean: (result: any) =>
        Array.isArray(result)
          ? result.map((row) => cleanRow(row, scoped.scopes))
          : cleanRow(result, scoped.scopes),
    };
  }

  /** Demande de suppression active qui contient la ligne, s'il y en a une. */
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
   * Une lecture ou écriture unitaire n'a rien trouvé parmi les lignes actives : si
   * la cible est en attente de suppression, on le signale (409) au lieu de
   * répondre « introuvable ». Les lignes supprimées sont simplement absentes.
   *
   * IMPORTANT : les promesses Prisma sont paresseuses (la requête ne démarre qu'à
   * l'appel de `.then()`). Le `await` doit donc se faire DANS `run()`, sinon la
   * requête s'exécute hors du contexte AsyncLocalStorage, `$allOperations` ne la
   * reconnaît pas comme interne et la récursion devient infinie.
   */
  async function assertNotPending(model: string, where?: Record<string, any>) {
    if (!where) return;
    await internalQueryContext.run(true, async () => {
      const pending = await raw(model).findFirst({
        where: {
          AND: [where, { suppressionStatut: SuppressionStatut.EN_ATTENTE }],
        },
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
   * Refuse de créer ou de rattacher une ligne à un parent en attente ou supprimé.
   * Lors d'une modification unitaire, une référence inchangée n'est pas revérifiée :
   * on peut encore modifier un agent dont le service est en attente de suppression.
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

  /** Le statut de suppression n'est écrit que par le moteur des demandes de suppression. */
  function guardStatus(model: string, data: any) {
    if (data && SOFT_DELETE_FIELD in data) {
      throw new DeletionValidationRequiredError(model);
    }
  }

  return base.$extends({
    name: 'soft-delete',

    // ---------- filtres et gardes des autres opérations ----------
    query: {
      $allModels: {
        /**
         * Ajoute les filtres des lignes actives et les gardes de statut, puis distingue,
         * pour les lectures et écritures unitaires, une ligne en attente d'une ligne
         * réellement absente.
         */
        async $allOperations(params: any) {
          // Requête interne (moteur de suppression) : exécutée telle quelle, sans filtre.
          if (internalQueryContext.getStore()) return params.query(params.args);
          const scoped = blocked.has('find')
            ? scopeArgs(params.model, params.args)
            : null;
          if (!scoped) return handle(params);
          const result = await handle({ ...params, args: scoped.args });
          return scoped.clean(result);
        },
      },
    },
  });

  /** Applique, selon l'opération, l'interdiction de suppression physique, les filtres et les gardes de statut et de parent. */
  async function handle({ model, operation, args, query }: any) {
    if (!models.has(model)) return query(args);

    // La suppression physique est interdite pour les modèles gérés. C'est cette
    // garde qui s'exécute réellement : les surcharges au niveau des modèles ne
    // survivent pas à l'aplatissement par `Object.assign` fait dans PrismaService.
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
  }
}
