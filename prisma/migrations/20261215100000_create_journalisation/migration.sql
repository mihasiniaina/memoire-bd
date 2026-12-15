-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "journalisation";

-- CreateEnum
CREATE TYPE "journalisation"."operation_journal" AS ENUM ('CREATION', 'MODIFICATION', 'DEMANDE_SUPPRESSION', 'SUPPRESSION_APPROUVEE', 'SUPPRESSION_REFUSEE', 'SUPPRESSION_PHYSIQUE');

-- CreateTable
CREATE TABLE "journalisation"."journal_actions" (
    "id" BIGSERIAL NOT NULL,
    "date_action" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "schema_cible" VARCHAR(63) NOT NULL,
    "table_cible" VARCHAR(63) NOT NULL,
    "identifiant_ligne" VARCHAR(255) NOT NULL,
    "operation" "journalisation"."operation_journal" NOT NULL,
    "action_metier" VARCHAR(255),
    "anciennes_valeurs" JSONB,
    "nouvelles_valeurs" JSONB,
    "champs_modifies" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "transaction_id" BIGINT NOT NULL,
    "utilisateur_id" INTEGER NOT NULL,

    CONSTRAINT "journal_actions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "journal_actions_date_action_idx" ON "journalisation"."journal_actions"("date_action");

-- CreateIndex
CREATE INDEX "journal_actions_schema_cible_table_cible_identifiant_ligne_idx" ON "journalisation"."journal_actions"("schema_cible", "table_cible", "identifiant_ligne");

-- CreateIndex
CREATE INDEX "journal_actions_utilisateur_id_date_action_idx" ON "journalisation"."journal_actions"("utilisateur_id", "date_action");

-- CreateIndex
CREATE INDEX "journal_actions_transaction_id_idx" ON "journalisation"."journal_actions"("transaction_id");

-- AddForeignKey
ALTER TABLE "journalisation"."journal_actions" ADD CONSTRAINT "journal_actions_utilisateur_id_fkey" FOREIGN KEY ("utilisateur_id") REFERENCES "utilisateur"."utilisateur"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

