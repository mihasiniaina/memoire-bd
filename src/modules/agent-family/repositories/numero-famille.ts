import { Prisma } from '../../../generated/prisma/client.js';
import type { DbClient } from '../../../infrastructure/prisma/db-client.type.js';

/** Membre de famille numéroté dans l'IDP. */
export type MembreNumerote = 'conjoint' | 'enfant';

const TABLES: Record<MembreNumerote, { table: Prisma.Sql; colonne: Prisma.Sql }> = {
  conjoint: { table: Prisma.sql`"personnel"."conjoints"`, colonne: Prisma.sql`"num_conjoint"` },
  enfant: { table: Prisma.sql`"personnel"."enfants"`, colonne: Prisma.sql`"num_enfant"` },
};

/**
 * Prochain numéro de conjoint ou d'enfant dans la famille d'un agent :
 * plus grand numéro déjà attribué à cet agent, plus un (1 pour le premier).
 *
 * Les membres supprimés logiquement comptent : un numéro n'est jamais réutilisé,
 * donc un IDP non plus. La ligne de l'agent est verrouillée jusqu'à la fin de
 * la transaction, pour que deux créations simultanées n'obtiennent pas le même
 * numéro. À appeler dans une transaction.
 */
export async function prochainNumeroFamille(
  tx: DbClient,
  membre: MembreNumerote,
  agentMatricule: number,
): Promise<number> {
  await tx.$queryRaw`SELECT 1 FROM "personnel"."agents" WHERE "matricule" = ${agentMatricule} FOR UPDATE`;
  const { table, colonne } = TABLES[membre];
  const [{ dernier }] = await tx.$queryRaw<{ dernier: number | null }[]>`
    SELECT max(m.${colonne})::int AS dernier
    FROM ${table} m
    JOIN "personnel"."famille_agents" f ON f."id" = m."id"
    WHERE f."agent_matricule" = ${agentMatricule}`;
  return (dernier ?? 0) + 1;
}
