-- Suivi des attestations, étape 1 : motif de refus, expiration, utilisation.
--
-- Aucun statut « expirée » ni « utilisée » : les dates suffisent.
--   utilisée             dt_utilisation renseignée
--   hors délai           dt_utilisation > dt_expiration
--   délai dépassé        date du jour > dt_expiration, sans utilisation

-- ---------------------------------------------------------------------------
-- Motifs de refus : saisie libre, formulation unique
-- ---------------------------------------------------------------------------
CREATE TABLE "pec"."motifs_refus" (
    "id" SERIAL NOT NULL,
    "libelle" VARCHAR(100) NOT NULL,
    "cle" VARCHAR(200) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "motifs_refus_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "chk_motif_refus_libelle" CHECK ("libelle" = btrim("libelle") AND "libelle" <> ''),
    CONSTRAINT "chk_motif_refus_cle" CHECK ("cle" ~ '^[a-z0-9]+( [a-z0-9]+)*$')
);

CREATE UNIQUE INDEX "motifs_refus_cle_key" ON "pec"."motifs_refus"("cle");

-- ---------------------------------------------------------------------------
-- Attestations
-- ---------------------------------------------------------------------------
ALTER TABLE "pec"."attestations"
    ADD COLUMN "dt_expiration" DATE,
    ADD COLUMN "dt_utilisation" DATE,
    ADD COLUMN "dt_refus" TIMESTAMP(3),
    ADD COLUMN "motif_refus_id" INTEGER,
    ADD COLUMN "explication_refus" VARCHAR(500);

CREATE INDEX "attestations_motif_refus_id_idx" ON "pec"."attestations"("motif_refus_id");

ALTER TABLE "pec"."attestations"
    ADD CONSTRAINT "attestations_motif_refus_id_fkey"
    FOREIGN KEY ("motif_refus_id") REFERENCES "pec"."motifs_refus"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Reprise des attestations existantes. Le journal est suspendu : ces dates sont
-- déduites, et le trigger attribuerait la reprise au dernier utilisateur.
-- ---------------------------------------------------------------------------
ALTER TABLE "pec"."attestations" DISABLE TRIGGER "journaliser";

-- Expiration : jour de la validation à Antananarivo + 30 jours.
UPDATE "pec"."attestations"
   SET "dt_expiration" =
       ("dt_validation" AT TIME ZONE 'UTC' AT TIME ZONE 'Indian/Antananarivo')::date + 30
 WHERE "statut" = 'validee' AND "dt_validation" IS NOT NULL;

-- Date de refus : dernier passage à « refusee » dans le journal. Sans trace,
-- elle reste vide. Le motif des anciens refus est inconnu.
UPDATE "pec"."attestations" a
   SET "dt_refus" = j.date_refus
  FROM (
    SELECT "identifiant_ligne", max("date_action") AT TIME ZONE 'UTC' AS date_refus
      FROM "journalisation"."journal_actions"
     WHERE "schema_cible" = 'pec' AND "table_cible" = 'attestations'
       AND "nouvelles_valeurs" ->> 'statut' = 'refusee'
       AND 'statut' = ANY ("champs_modifies")
     GROUP BY "identifiant_ligne"
  ) j
 WHERE a."statut" = 'refusee' AND j."identifiant_ligne" = a."id"::text;

ALTER TABLE "pec"."attestations" ENABLE TRIGGER "journaliser";

-- ---------------------------------------------------------------------------
-- Cohérence entre le statut et les dates
-- ---------------------------------------------------------------------------
ALTER TABLE "pec"."attestations"
    ADD CONSTRAINT "chk_attestation_refus" CHECK (
      "statut" = 'refusee'
      OR ("dt_refus" IS NULL AND "motif_refus_id" IS NULL AND "explication_refus" IS NULL)
    ),
    ADD CONSTRAINT "chk_attestation_validite" CHECK (
      "statut" = 'validee' OR ("dt_expiration" IS NULL AND "dt_utilisation" IS NULL)
    ),
    ADD CONSTRAINT "chk_attestation_utilisation" CHECK (
      "dt_utilisation" IS NULL OR "dt_utilisation" >= "dt_validation"::date
    );
