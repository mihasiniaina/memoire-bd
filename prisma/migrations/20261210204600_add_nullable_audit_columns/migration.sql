DO $$
BEGIN
  IF current_setting('server_version_num')::integer < 110000 THEN
    RAISE EXCEPTION 'Audit migration requires PostgreSQL 11+ for non-rewriting constant defaults';
  END IF;
END
$$;

ALTER TABLE "identifiant"."personnes"
  ADD COLUMN "created_by" INTEGER DEFAULT 0,
  ADD COLUMN "updated_by" INTEGER DEFAULT 0;
ALTER TABLE "personnel"."agents"
  ADD COLUMN "created_by" INTEGER DEFAULT 0,
  ADD COLUMN "updated_by" INTEGER DEFAULT 0;
ALTER TABLE "personnel"."categories_agents"
  ADD COLUMN "created_by" INTEGER DEFAULT 0,
  ADD COLUMN "updated_by" INTEGER DEFAULT 0;
ALTER TABLE "personnel"."directions"
  ADD COLUMN "created_by" INTEGER DEFAULT 0,
  ADD COLUMN "updated_by" INTEGER DEFAULT 0;
ALTER TABLE "personnel"."services"
  ADD COLUMN "created_by" INTEGER DEFAULT 0,
  ADD COLUMN "updated_by" INTEGER DEFAULT 0;
ALTER TABLE "personnel"."famille_agents"
  ADD COLUMN "created_by" INTEGER DEFAULT 0,
  ADD COLUMN "updated_by" INTEGER DEFAULT 0;
ALTER TABLE "personnel"."conjoints"
  ADD COLUMN "created_by" INTEGER DEFAULT 0,
  ADD COLUMN "updated_by" INTEGER DEFAULT 0;
ALTER TABLE "personnel"."enfants"
  ADD COLUMN "created_by" INTEGER DEFAULT 0,
  ADD COLUMN "updated_by" INTEGER DEFAULT 0;
ALTER TABLE "personnel"."structure_organisationnelle"
  ADD COLUMN "created_by" INTEGER DEFAULT 0,
  ADD COLUMN "updated_by" INTEGER DEFAULT 0;
ALTER TABLE "personnel"."agences"
  ADD COLUMN "created_by" INTEGER DEFAULT 0,
  ADD COLUMN "updated_by" INTEGER DEFAULT 0;
ALTER TABLE "pec"."prestataires"
  ADD COLUMN "created_by" INTEGER DEFAULT 0,
  ADD COLUMN "updated_by" INTEGER DEFAULT 0;
ALTER TABLE "pec"."lieux"
  ADD COLUMN "created_by" INTEGER DEFAULT 0,
  ADD COLUMN "updated_by" INTEGER DEFAULT 0;
ALTER TABLE "pec"."categories_prestataire"
  ADD COLUMN "created_by" INTEGER DEFAULT 0,
  ADD COLUMN "updated_by" INTEGER DEFAULT 0;
ALTER TABLE "pec"."beneficiaires"
  ADD COLUMN "created_by" INTEGER DEFAULT 0,
  ADD COLUMN "updated_by" INTEGER DEFAULT 0;
ALTER TABLE "pec"."attestations"
  ADD COLUMN "created_by" INTEGER DEFAULT 0,
  ADD COLUMN "updated_by" INTEGER DEFAULT 0;
ALTER TABLE "utilisateur"."utilisateur"
  ADD COLUMN "created_by" INTEGER DEFAULT 0,
  ADD COLUMN "updated_by" INTEGER DEFAULT 0;
ALTER TABLE "securite"."roles"
  ADD COLUMN "created_by" INTEGER DEFAULT 0,
  ADD COLUMN "updated_by" INTEGER DEFAULT 0;
ALTER TABLE "securite"."groupes"
  ADD COLUMN "created_by" INTEGER DEFAULT 0,
  ADD COLUMN "updated_by" INTEGER DEFAULT 0;
ALTER TABLE "securite"."invitations"
  ADD COLUMN "updated_by" INTEGER DEFAULT 0;

ALTER TABLE "securite"."invitations"
  DROP CONSTRAINT "invitations_creee_par_id_fkey";

ALTER TABLE "identifiant"."personnes"
  ADD CONSTRAINT "personnes_created_by_fkey" FOREIGN KEY ("created_by")
  REFERENCES "utilisateur"."utilisateur"("id") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID,
  ADD CONSTRAINT "personnes_updated_by_fkey" FOREIGN KEY ("updated_by")
  REFERENCES "utilisateur"."utilisateur"("id") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;
ALTER TABLE "personnel"."agents"
  ADD CONSTRAINT "agents_created_by_fkey" FOREIGN KEY ("created_by")
  REFERENCES "utilisateur"."utilisateur"("id") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID,
  ADD CONSTRAINT "agents_updated_by_fkey" FOREIGN KEY ("updated_by")
  REFERENCES "utilisateur"."utilisateur"("id") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;
ALTER TABLE "personnel"."categories_agents"
  ADD CONSTRAINT "categories_agents_created_by_fkey" FOREIGN KEY ("created_by")
  REFERENCES "utilisateur"."utilisateur"("id") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID,
  ADD CONSTRAINT "categories_agents_updated_by_fkey" FOREIGN KEY ("updated_by")
  REFERENCES "utilisateur"."utilisateur"("id") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;
ALTER TABLE "personnel"."directions"
  ADD CONSTRAINT "directions_created_by_fkey" FOREIGN KEY ("created_by")
  REFERENCES "utilisateur"."utilisateur"("id") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID,
  ADD CONSTRAINT "directions_updated_by_fkey" FOREIGN KEY ("updated_by")
  REFERENCES "utilisateur"."utilisateur"("id") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;
ALTER TABLE "personnel"."services"
  ADD CONSTRAINT "services_created_by_fkey" FOREIGN KEY ("created_by")
  REFERENCES "utilisateur"."utilisateur"("id") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID,
  ADD CONSTRAINT "services_updated_by_fkey" FOREIGN KEY ("updated_by")
  REFERENCES "utilisateur"."utilisateur"("id") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;
ALTER TABLE "personnel"."famille_agents"
  ADD CONSTRAINT "famille_agents_created_by_fkey" FOREIGN KEY ("created_by")
  REFERENCES "utilisateur"."utilisateur"("id") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID,
  ADD CONSTRAINT "famille_agents_updated_by_fkey" FOREIGN KEY ("updated_by")
  REFERENCES "utilisateur"."utilisateur"("id") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;
ALTER TABLE "personnel"."conjoints"
  ADD CONSTRAINT "conjoints_created_by_fkey" FOREIGN KEY ("created_by")
  REFERENCES "utilisateur"."utilisateur"("id") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID,
  ADD CONSTRAINT "conjoints_updated_by_fkey" FOREIGN KEY ("updated_by")
  REFERENCES "utilisateur"."utilisateur"("id") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;
ALTER TABLE "personnel"."enfants"
  ADD CONSTRAINT "enfants_created_by_fkey" FOREIGN KEY ("created_by")
  REFERENCES "utilisateur"."utilisateur"("id") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID,
  ADD CONSTRAINT "enfants_updated_by_fkey" FOREIGN KEY ("updated_by")
  REFERENCES "utilisateur"."utilisateur"("id") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;
ALTER TABLE "personnel"."structure_organisationnelle"
  ADD CONSTRAINT "structure_organisationnelle_created_by_fkey" FOREIGN KEY ("created_by")
  REFERENCES "utilisateur"."utilisateur"("id") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID,
  ADD CONSTRAINT "structure_organisationnelle_updated_by_fkey" FOREIGN KEY ("updated_by")
  REFERENCES "utilisateur"."utilisateur"("id") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;
ALTER TABLE "personnel"."agences"
  ADD CONSTRAINT "agences_created_by_fkey" FOREIGN KEY ("created_by")
  REFERENCES "utilisateur"."utilisateur"("id") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID,
  ADD CONSTRAINT "agences_updated_by_fkey" FOREIGN KEY ("updated_by")
  REFERENCES "utilisateur"."utilisateur"("id") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;
ALTER TABLE "pec"."prestataires"
  ADD CONSTRAINT "prestataires_created_by_fkey" FOREIGN KEY ("created_by")
  REFERENCES "utilisateur"."utilisateur"("id") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID,
  ADD CONSTRAINT "prestataires_updated_by_fkey" FOREIGN KEY ("updated_by")
  REFERENCES "utilisateur"."utilisateur"("id") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;
ALTER TABLE "pec"."lieux"
  ADD CONSTRAINT "lieux_created_by_fkey" FOREIGN KEY ("created_by")
  REFERENCES "utilisateur"."utilisateur"("id") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID,
  ADD CONSTRAINT "lieux_updated_by_fkey" FOREIGN KEY ("updated_by")
  REFERENCES "utilisateur"."utilisateur"("id") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;
ALTER TABLE "pec"."categories_prestataire"
  ADD CONSTRAINT "categories_prestataire_created_by_fkey" FOREIGN KEY ("created_by")
  REFERENCES "utilisateur"."utilisateur"("id") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID,
  ADD CONSTRAINT "categories_prestataire_updated_by_fkey" FOREIGN KEY ("updated_by")
  REFERENCES "utilisateur"."utilisateur"("id") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;
ALTER TABLE "pec"."beneficiaires"
  ADD CONSTRAINT "beneficiaires_created_by_fkey" FOREIGN KEY ("created_by")
  REFERENCES "utilisateur"."utilisateur"("id") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID,
  ADD CONSTRAINT "beneficiaires_updated_by_fkey" FOREIGN KEY ("updated_by")
  REFERENCES "utilisateur"."utilisateur"("id") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;
ALTER TABLE "pec"."attestations"
  ADD CONSTRAINT "attestations_created_by_fkey" FOREIGN KEY ("created_by")
  REFERENCES "utilisateur"."utilisateur"("id") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID,
  ADD CONSTRAINT "attestations_updated_by_fkey" FOREIGN KEY ("updated_by")
  REFERENCES "utilisateur"."utilisateur"("id") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;
ALTER TABLE "utilisateur"."utilisateur"
  ADD CONSTRAINT "utilisateur_created_by_fkey" FOREIGN KEY ("created_by")
  REFERENCES "utilisateur"."utilisateur"("id") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID,
  ADD CONSTRAINT "utilisateur_updated_by_fkey" FOREIGN KEY ("updated_by")
  REFERENCES "utilisateur"."utilisateur"("id") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;
ALTER TABLE "securite"."roles"
  ADD CONSTRAINT "roles_created_by_fkey" FOREIGN KEY ("created_by")
  REFERENCES "utilisateur"."utilisateur"("id") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID,
  ADD CONSTRAINT "roles_updated_by_fkey" FOREIGN KEY ("updated_by")
  REFERENCES "utilisateur"."utilisateur"("id") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;
ALTER TABLE "securite"."groupes"
  ADD CONSTRAINT "groupes_created_by_fkey" FOREIGN KEY ("created_by")
  REFERENCES "utilisateur"."utilisateur"("id") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID,
  ADD CONSTRAINT "groupes_updated_by_fkey" FOREIGN KEY ("updated_by")
  REFERENCES "utilisateur"."utilisateur"("id") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;
ALTER TABLE "securite"."invitations"
  ADD CONSTRAINT "invitations_creee_par_id_fkey" FOREIGN KEY ("creee_par_id")
  REFERENCES "utilisateur"."utilisateur"("id") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID,
  ADD CONSTRAINT "invitations_updated_by_fkey" FOREIGN KEY ("updated_by")
  REFERENCES "utilisateur"."utilisateur"("id") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;

CREATE INDEX "personnes_created_by_idx" ON "identifiant"."personnes"("created_by");
CREATE INDEX "personnes_updated_by_idx" ON "identifiant"."personnes"("updated_by");
CREATE INDEX "agents_created_by_idx" ON "personnel"."agents"("created_by");
CREATE INDEX "agents_updated_by_idx" ON "personnel"."agents"("updated_by");
CREATE INDEX "famille_agents_created_by_idx" ON "personnel"."famille_agents"("created_by");
CREATE INDEX "famille_agents_updated_by_idx" ON "personnel"."famille_agents"("updated_by");
CREATE INDEX "beneficiaires_created_by_idx" ON "pec"."beneficiaires"("created_by");
CREATE INDEX "beneficiaires_updated_by_idx" ON "pec"."beneficiaires"("updated_by");
CREATE INDEX "attestations_created_by_idx" ON "pec"."attestations"("created_by");
CREATE INDEX "attestations_updated_by_idx" ON "pec"."attestations"("updated_by");
