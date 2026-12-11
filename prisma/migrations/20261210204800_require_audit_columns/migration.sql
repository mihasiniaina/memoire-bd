ALTER TABLE "identifiant"."personnes"
  ALTER COLUMN "created_by" SET DEFAULT 0,
  ALTER COLUMN "updated_by" SET DEFAULT 0,
  ALTER COLUMN "created_by" SET NOT NULL,
  ALTER COLUMN "updated_by" SET NOT NULL;
ALTER TABLE "personnel"."agents"
  ALTER COLUMN "created_by" SET DEFAULT 0,
  ALTER COLUMN "updated_by" SET DEFAULT 0,
  ALTER COLUMN "created_by" SET NOT NULL,
  ALTER COLUMN "updated_by" SET NOT NULL;
ALTER TABLE "personnel"."categories_agents"
  ALTER COLUMN "created_by" SET DEFAULT 0,
  ALTER COLUMN "updated_by" SET DEFAULT 0,
  ALTER COLUMN "created_by" SET NOT NULL,
  ALTER COLUMN "updated_by" SET NOT NULL;
ALTER TABLE "personnel"."directions"
  ALTER COLUMN "created_by" SET DEFAULT 0,
  ALTER COLUMN "updated_by" SET DEFAULT 0,
  ALTER COLUMN "created_by" SET NOT NULL,
  ALTER COLUMN "updated_by" SET NOT NULL;
ALTER TABLE "personnel"."services"
  ALTER COLUMN "created_by" SET DEFAULT 0,
  ALTER COLUMN "updated_by" SET DEFAULT 0,
  ALTER COLUMN "created_by" SET NOT NULL,
  ALTER COLUMN "updated_by" SET NOT NULL;
ALTER TABLE "personnel"."famille_agents"
  ALTER COLUMN "created_by" SET DEFAULT 0,
  ALTER COLUMN "updated_by" SET DEFAULT 0,
  ALTER COLUMN "created_by" SET NOT NULL,
  ALTER COLUMN "updated_by" SET NOT NULL;
ALTER TABLE "personnel"."conjoints"
  ALTER COLUMN "created_by" SET DEFAULT 0,
  ALTER COLUMN "updated_by" SET DEFAULT 0,
  ALTER COLUMN "created_by" SET NOT NULL,
  ALTER COLUMN "updated_by" SET NOT NULL;
ALTER TABLE "personnel"."enfants"
  ALTER COLUMN "created_by" SET DEFAULT 0,
  ALTER COLUMN "updated_by" SET DEFAULT 0,
  ALTER COLUMN "created_by" SET NOT NULL,
  ALTER COLUMN "updated_by" SET NOT NULL;
ALTER TABLE "personnel"."structure_organisationnelle"
  ALTER COLUMN "created_by" SET DEFAULT 0,
  ALTER COLUMN "updated_by" SET DEFAULT 0,
  ALTER COLUMN "created_by" SET NOT NULL,
  ALTER COLUMN "updated_by" SET NOT NULL;
ALTER TABLE "personnel"."agences"
  ALTER COLUMN "created_by" SET DEFAULT 0,
  ALTER COLUMN "updated_by" SET DEFAULT 0,
  ALTER COLUMN "created_by" SET NOT NULL,
  ALTER COLUMN "updated_by" SET NOT NULL;
ALTER TABLE "pec"."prestataires"
  ALTER COLUMN "created_by" SET DEFAULT 0,
  ALTER COLUMN "updated_by" SET DEFAULT 0,
  ALTER COLUMN "created_by" SET NOT NULL,
  ALTER COLUMN "updated_by" SET NOT NULL;
ALTER TABLE "pec"."lieux"
  ALTER COLUMN "created_by" SET DEFAULT 0,
  ALTER COLUMN "updated_by" SET DEFAULT 0,
  ALTER COLUMN "created_by" SET NOT NULL,
  ALTER COLUMN "updated_by" SET NOT NULL;
ALTER TABLE "pec"."categories_prestataire"
  ALTER COLUMN "created_by" SET DEFAULT 0,
  ALTER COLUMN "updated_by" SET DEFAULT 0,
  ALTER COLUMN "created_by" SET NOT NULL,
  ALTER COLUMN "updated_by" SET NOT NULL;
ALTER TABLE "pec"."beneficiaires"
  ALTER COLUMN "created_by" SET DEFAULT 0,
  ALTER COLUMN "updated_by" SET DEFAULT 0,
  ALTER COLUMN "created_by" SET NOT NULL,
  ALTER COLUMN "updated_by" SET NOT NULL;
ALTER TABLE "pec"."attestations"
  ALTER COLUMN "created_by" SET DEFAULT 0,
  ALTER COLUMN "updated_by" SET DEFAULT 0,
  ALTER COLUMN "created_by" SET NOT NULL,
  ALTER COLUMN "updated_by" SET NOT NULL;
ALTER TABLE "utilisateur"."utilisateur"
  ALTER COLUMN "created_by" SET DEFAULT 0,
  ALTER COLUMN "updated_by" SET DEFAULT 0;
ALTER TABLE "securite"."roles"
  ALTER COLUMN "created_by" SET DEFAULT 0,
  ALTER COLUMN "updated_by" SET DEFAULT 0,
  ALTER COLUMN "created_by" SET NOT NULL,
  ALTER COLUMN "updated_by" SET NOT NULL;
ALTER TABLE "securite"."groupes"
  ALTER COLUMN "created_by" SET DEFAULT 0,
  ALTER COLUMN "updated_by" SET DEFAULT 0,
  ALTER COLUMN "created_by" SET NOT NULL,
  ALTER COLUMN "updated_by" SET NOT NULL;
ALTER TABLE "securite"."invitations"
  ALTER COLUMN "creee_par_id" SET DEFAULT 0,
  ALTER COLUMN "updated_by" SET DEFAULT 0,
  ALTER COLUMN "creee_par_id" SET NOT NULL,
  ALTER COLUMN "updated_by" SET NOT NULL;
