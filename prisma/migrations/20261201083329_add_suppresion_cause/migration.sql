-- AlterTable
ALTER TABLE "identifiant"."personnes" ADD COLUMN     "cause_suppression" TEXT;

-- AlterTable
ALTER TABLE "pec"."attestations" ADD COLUMN     "cause_suppression" TEXT;

-- AlterTable
ALTER TABLE "pec"."beneficiaires" ADD COLUMN     "cause_suppression" TEXT;

-- AlterTable
ALTER TABLE "pec"."categories_prestataire" ADD COLUMN     "cause_suppression" TEXT;

-- AlterTable
ALTER TABLE "pec"."lieux" ADD COLUMN     "cause_suppression" TEXT;

-- AlterTable
ALTER TABLE "pec"."prestataires" ADD COLUMN     "cause_suppression" TEXT;

-- AlterTable
ALTER TABLE "personnel"."agences" ADD COLUMN     "cause_suppression" TEXT;

-- AlterTable
ALTER TABLE "personnel"."agents" ADD COLUMN     "cause_suppression" TEXT;

-- AlterTable
ALTER TABLE "personnel"."categories_agents" ADD COLUMN     "cause_suppression" TEXT;

-- AlterTable
ALTER TABLE "personnel"."conjoints" ADD COLUMN     "cause_suppression" TEXT;

-- AlterTable
ALTER TABLE "personnel"."directions" ADD COLUMN     "cause_suppression" TEXT;

-- AlterTable
ALTER TABLE "personnel"."enfants" ADD COLUMN     "cause_suppression" TEXT;

-- AlterTable
ALTER TABLE "personnel"."famille_agents" ADD COLUMN     "cause_suppression" TEXT;

-- AlterTable
ALTER TABLE "personnel"."services" ADD COLUMN     "cause_suppression" TEXT;

-- AlterTable
ALTER TABLE "personnel"."structure_organisationnelle" ADD COLUMN     "cause_suppression" TEXT;
