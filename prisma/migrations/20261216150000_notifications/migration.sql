-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "notification";

-- CreateEnum
CREATE TYPE "notification"."categorie_notification" AS ENUM ('ciblee', 'permission');

-- CreateEnum
CREATE TYPE "notification"."action_notification" AS ENUM ('creation', 'modification', 'demande_suppression', 'suppression_approuvee', 'suppression_rejetee', 'suppression_annulee', 'demande_attestation', 'decision_attestation');

-- CreateEnum
CREATE TYPE "notification"."statut_notification" AS ENUM ('non_lue', 'lue');

-- CreateTable
CREATE TABLE "notification"."notifications" (
    "id" BIGSERIAL NOT NULL,
    "type" VARCHAR(100) NOT NULL,
    "action" "notification"."action_notification" NOT NULL,
    "categorie" "notification"."categorie_notification" NOT NULL,
    "permission_cible" VARCHAR(150),
    "ressource_type" VARCHAR(63) NOT NULL,
    "ressource_id" VARCHAR(255),
    "cliquable" BOOLEAN NOT NULL,
    "titre" VARCHAR(255) NOT NULL,
    "message" TEXT NOT NULL,
    "payload" JSONB NOT NULL DEFAULT '{}',
    "acteur_id" INTEGER,
    "creee_le" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publiee_le" TIMESTAMPTZ(6),
    "tentatives" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification"."notification_destinataires" (
    "id" BIGSERIAL NOT NULL,
    "notification_id" BIGINT NOT NULL,
    "utilisateur_id" INTEGER NOT NULL,
    "statut" "notification"."statut_notification" NOT NULL DEFAULT 'non_lue',
    "lue_le" TIMESTAMPTZ(6),
    "creee_le" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_destinataires_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "notifications_publiee_le_id_idx" ON "notification"."notifications"("publiee_le", "id");

-- CreateIndex
CREATE INDEX "notifications_creee_le_idx" ON "notification"."notifications"("creee_le");

-- CreateIndex
CREATE INDEX "notification_destinataires_utilisateur_id_statut_creee_le_idx" ON "notification"."notification_destinataires"("utilisateur_id", "statut", "creee_le");

-- CreateIndex
CREATE INDEX "notification_destinataires_statut_creee_le_idx" ON "notification"."notification_destinataires"("statut", "creee_le");

-- CreateIndex
CREATE UNIQUE INDEX "notification_destinataires_notification_id_utilisateur_id_key" ON "notification"."notification_destinataires"("notification_id", "utilisateur_id");

-- AddForeignKey
ALTER TABLE "notification"."notifications" ADD CONSTRAINT "notifications_acteur_id_fkey" FOREIGN KEY ("acteur_id") REFERENCES "utilisateur"."utilisateur"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification"."notification_destinataires" ADD CONSTRAINT "notification_destinataires_notification_id_fkey" FOREIGN KEY ("notification_id") REFERENCES "notification"."notifications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification"."notification_destinataires" ADD CONSTRAINT "notification_destinataires_utilisateur_id_fkey" FOREIGN KEY ("utilisateur_id") REFERENCES "utilisateur"."utilisateur"("id") ON DELETE CASCADE ON UPDATE CASCADE;

