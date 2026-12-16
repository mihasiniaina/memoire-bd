-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "suppression";

-- CreateEnum
CREATE TYPE "suppression"."statut_demande_suppression" AS ENUM ('en_attente', 'approuvee', 'rejetee', 'annulee');

-- CreateEnum
CREATE TYPE "suppression"."role_element_suppression" AS ENUM ('racine', 'regroupement', 'fille');


-- CreateTable
CREATE TABLE "suppression"."demandes_suppression" (
    "id" SERIAL NOT NULL,
    "racine_modele" VARCHAR(63) NOT NULL,
    "racine_identifiant" VARCHAR(255) NOT NULL,
    "racine_libelle" VARCHAR(255) NOT NULL,
    "avec_filles" BOOLEAN NOT NULL,
    "motif" TEXT NOT NULL,
    "statut" "suppression"."statut_demande_suppression" NOT NULL DEFAULT 'en_attente',
    "demandee_par" INTEGER NOT NULL,
    "demandee_le" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidee_par" INTEGER,
    "decidee_le" TIMESTAMPTZ(6),
    "commentaire_decision" TEXT,

    CONSTRAINT "demandes_suppression_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "suppression"."elements_demande_suppression" (
    "id" SERIAL NOT NULL,
    "demande_id" INTEGER NOT NULL,
    "modele" VARCHAR(63) NOT NULL,
    "identifiant" VARCHAR(255) NOT NULL,
    "role" "suppression"."role_element_suppression" NOT NULL,
    "parent" VARCHAR(320),
    "libelle" VARCHAR(255) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "elements_demande_suppression_pkey" PRIMARY KEY ("id")
);


-- CreateIndex
CREATE INDEX "demandes_suppression_statut_demandee_le_idx" ON "suppression"."demandes_suppression"("statut", "demandee_le");

-- CreateIndex
CREATE INDEX "demandes_suppression_racine_modele_racine_identifiant_idx" ON "suppression"."demandes_suppression"("racine_modele", "racine_identifiant");

-- CreateIndex
CREATE INDEX "elements_demande_suppression_demande_id_idx" ON "suppression"."elements_demande_suppression"("demande_id");


-- AddForeignKey
ALTER TABLE "suppression"."demandes_suppression" ADD CONSTRAINT "demandes_suppression_demandee_par_fkey" FOREIGN KEY ("demandee_par") REFERENCES "utilisateur"."utilisateur"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "suppression"."demandes_suppression" ADD CONSTRAINT "demandes_suppression_decidee_par_fkey" FOREIGN KEY ("decidee_par") REFERENCES "utilisateur"."utilisateur"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "suppression"."elements_demande_suppression" ADD CONSTRAINT "elements_demande_suppression_demande_id_fkey" FOREIGN KEY ("demande_id") REFERENCES "suppression"."demandes_suppression"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Une ligne ne peut figurer que dans une seule demande active : garanti par la
-- base, même si deux demandes concurrentes passent les contrôles applicatifs.
CREATE UNIQUE INDEX "elements_demande_suppression_ligne_active_key"
    ON "suppression"."elements_demande_suppression" ("modele", "identifiant")
    WHERE "active";

-- Une seule décision par demande : décideur et date vont ensemble.
ALTER TABLE "suppression"."demandes_suppression"
    ADD CONSTRAINT "demandes_suppression_decision_check" CHECK (
        ("statut" = 'en_attente' AND "decidee_par" IS NULL AND "decidee_le" IS NULL)
        OR ("statut" <> 'en_attente' AND "decidee_par" IS NOT NULL AND "decidee_le" IS NOT NULL)
    );
