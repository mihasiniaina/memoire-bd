import { AsyncLocalStorage } from 'node:async_hooks';
import { Prisma, type PrismaClient } from '../../generated/prisma/client.js';
import type { ContexteJournal } from '../audit/audit-context.service.js';
import { MODELES_AUDITES } from '../audit/audit.extension.js';

/** Marque l'exécution à l'intérieur d'une transaction déjà contextualisée. */
export const transactionJournalisee = new AsyncLocalStorage<true>();

const ECRITURES = new Set([
  'create',
  'createMany',
  'createManyAndReturn',
  'update',
  'updateMany',
  'updateManyAndReturn',
  'upsert',
  'delete',
  'deleteMany',
]);

type ClientSql = Pick<PrismaClient, '$executeRaw'>;

/**
 * Transmet le contexte au trigger `journalisation.tracer()` via des variables
 * locales à la transaction (`set_config(..., true)`).
 */
export function definirContexteJournal(
  client: ClientSql,
  contexte: ContexteJournal,
): Prisma.PrismaPromise<number> {
  return client.$executeRaw`SELECT
    set_config('journal.action', ${contexte.action ?? ''}, true),
    set_config('journal.acteur', ${contexte.acteurId?.toString() ?? ''}, true)`;
}

type TransactionLot = (
  requetes: Prisma.PrismaPromise<unknown>[],
) => Promise<unknown[]>;

/**
 * Exécute chaque écriture isolée sur un modèle journalisé dans un lot
 * `[set_config, écriture]`, pour que le trigger lise le libellé et l'acteur
 * dans la même transaction. Les écritures faites dans une transaction
 * interactive sont déjà couvertes par `envelopperTransactions`.
 */
export function createJournalExtension<T extends PrismaClient>(
  base: T,
  contexte: () => ContexteJournal | undefined,
  transactionLot: TransactionLot,
): T {
  return base.$extends({
    name: 'journal',
    query: {
      $allModels: {
        /** Transmet à PostgreSQL le contexte du journal (action, acteur) pour les écritures des modèles audités. */
        async $allOperations({ model, operation, args, query }) {
          if (!ECRITURES.has(operation) || !MODELES_AUDITES.has(model)) {
            return query(args);
          }
          const ctx = contexte();
          if (ctx === undefined || transactionJournalisee.getStore()) {
            return query(args);
          }
          const [, resultat] = await transactionLot([
            definirContexteJournal(base, ctx),
            query(args) as Prisma.PrismaPromise<unknown>,
          ]);
          return resultat;
        },
      },
    },
  }) as unknown as T;
}

type Transaction = (...args: any[]) => Promise<any>;

/**
 * Enveloppe `$transaction` : la transaction commence par `set_config`, puis
 * s'exécute sous `transactionJournalisee` pour que l'extension ne relance pas
 * de lot imbriqué. Couvre la forme interactive et la forme en lot.
 */
export function envelopperTransactions(
  transaction: Transaction,
  client: ClientSql,
  contexte: () => ContexteJournal | undefined,
): Transaction {
  return (arg: unknown, options?: unknown) => {
    const ctx = contexte();
    if (ctx === undefined) return transaction(arg, options);

    if (typeof arg === 'function') {
      return transaction(async (tx: ClientSql) => {
        await definirContexteJournal(tx, ctx);
        return transactionJournalisee.run(true, () =>
          (arg as (tx: ClientSql) => Promise<unknown>)(tx),
        );
      }, options);
    }
    if (Array.isArray(arg)) {
      return transactionJournalisee
        .run(true, () =>
          transaction([definirContexteJournal(client, ctx), ...arg], options),
        )
        .then((resultats: unknown[]) => resultats.slice(1));
    }
    return transaction(arg, options);
  };
}
