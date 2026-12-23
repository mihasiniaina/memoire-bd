-- Les prestations deviennent une table métier : liste unique gérée par la CEM,
-- prestations couvertes par chaque prestataire, prestation d'une attestation.
--
-- `prestataires.liste_prestation` reste en place tant que l'application
-- l'utilise ; la migration qui la retirera refera la reprise.
-- `attestations.nature_prestation` reste aussi : c'est le nom de la prestation
-- au jour de la demande, tel qu'imprimé sur le PDF.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
CREATE TABLE "pec"."prestations" (
    "id" SERIAL NOT NULL,
    "nom" VARCHAR(100) NOT NULL,
    "cle" VARCHAR(200) NOT NULL,
    "suppressionStatut" "identifiant"."suppression_statut",
    "cause_suppression" TEXT,
    "created_by" INTEGER NOT NULL DEFAULT 0,
    "updated_by" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "prestations_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "chk_prestation_nom" CHECK ("nom" = btrim("nom") AND "nom" <> ''),
    CONSTRAINT "chk_prestation_cle" CHECK ("cle" ~ '^[a-z0-9]+( [a-z0-9]+)*$')
);

-- Une prestation supprimée (rejete) libère son nom.
CREATE UNIQUE INDEX "prestations_cle_uniq"
    ON "pec"."prestations" ("cle")
    WHERE "suppressionStatut" IS DISTINCT FROM 'rejete';
CREATE INDEX "prestations_created_by_idx" ON "pec"."prestations"("created_by");
CREATE INDEX "prestations_updated_by_idx" ON "pec"."prestations"("updated_by");

CREATE TABLE "pec"."prestataire_prestations" (
    "prestataire_id" INTEGER NOT NULL,
    "prestation_id" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "prestataire_prestations_pkey" PRIMARY KEY ("prestataire_id", "prestation_id")
);
CREATE INDEX "prestataire_prestations_prestation_id_idx"
    ON "pec"."prestataire_prestations"("prestation_id");

-- Vide pour les attestations antérieures dont le texte ne correspond à rien.
ALTER TABLE "pec"."attestations" ADD COLUMN "prestation_id" INTEGER;
CREATE INDEX "attestations_prestation_id_idx" ON "pec"."attestations"("prestation_id");

ALTER TABLE "pec"."prestations"
    ADD CONSTRAINT "prestations_created_by_fkey" FOREIGN KEY ("created_by")
    REFERENCES "utilisateur"."utilisateur"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "prestations_updated_by_fkey" FOREIGN KEY ("updated_by")
    REFERENCES "utilisateur"."utilisateur"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "pec"."prestataire_prestations"
    ADD CONSTRAINT "prestataire_prestations_prestataire_id_fkey" FOREIGN KEY ("prestataire_id")
    REFERENCES "pec"."prestataires"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    ADD CONSTRAINT "prestataire_prestations_prestation_id_fkey" FOREIGN KEY ("prestation_id")
    REFERENCES "pec"."prestations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "pec"."attestations"
    ADD CONSTRAINT "attestations_prestation_id_fkey" FOREIGN KEY ("prestation_id")
    REFERENCES "pec"."prestations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Reprise. La clé suit la même règle que `cleMotif` (cle-motif.ts) : sans
-- accents, majuscules, ponctuation ni espaces superflus.
-- ---------------------------------------------------------------------------
CREATE FUNCTION pg_temp.cle_prestation(texte text) RETURNS text
LANGUAGE sql AS $$
  SELECT btrim(regexp_replace(
    lower(regexp_replace(
      normalize(
        replace(replace(replace(replace(texte, 'œ', 'oe'), 'Œ', 'oe'), 'æ', 'ae'), 'Æ', 'ae'),
        NFD),
      '[' || chr(768) || '-' || chr(879) || ']', '', 'g')),
    '[^a-z0-9]+', ' ', 'g'))
$$;

CREATE TEMP TABLE reprise_prestations AS
SELECT DISTINCT ON (prestataire_id, cle) *
  FROM (
    SELECT p."id" AS prestataire_id, n.nom, pg_temp.cle_prestation(n.nom) AS cle
      FROM "pec"."prestataires" p
     CROSS JOIN LATERAL regexp_split_to_table(p."liste_prestation", '[,;\n\r]+') AS morceau
     CROSS JOIN LATERAL (
       SELECT btrim(left(btrim(morceau, E' \t'), 100), E' \t') AS nom
     ) n
  ) s
 WHERE cle <> ''
 ORDER BY prestataire_id, cle, nom;

-- Première formulation rencontrée, prestataire le plus ancien d'abord.
INSERT INTO "pec"."prestations" ("nom", "cle")
SELECT nom, cle
  FROM (SELECT DISTINCT ON (cle) cle, nom FROM reprise_prestations ORDER BY cle, prestataire_id) d
 ORDER BY cle;

INSERT INTO "pec"."prestataire_prestations" ("prestataire_id", "prestation_id")
SELECT r.prestataire_id, p."id"
  FROM reprise_prestations r
  JOIN "pec"."prestations" p ON p."cle" = r.cle;

-- Le journal est suspendu : il attribuerait la reprise au dernier utilisateur.
ALTER TABLE "pec"."attestations" DISABLE TRIGGER "journaliser";
UPDATE "pec"."attestations" a
   SET "prestation_id" = p."id"
  FROM "pec"."prestations" p
 WHERE p."cle" = pg_temp.cle_prestation(a."nature_prestation");
ALTER TABLE "pec"."attestations" ENABLE TRIGGER "journaliser";

DROP TABLE reprise_prestations;
DROP FUNCTION pg_temp.cle_prestation(text);

-- Journalisation, activée après la reprise.
SELECT "journalisation"."activer"('"pec"."prestations"');
SELECT "journalisation"."activer"('"pec"."prestataire_prestations"');
