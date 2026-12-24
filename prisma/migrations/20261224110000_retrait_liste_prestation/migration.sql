-- Les prestations d'un prestataire ne sont plus du texte libre : retrait de
-- `liste_prestation`, remplacée par `prestataire_prestations`.
--
-- La première reprise (20261224090000) est refaite pour les seules fiches créées
-- ou modifiées depuis. Les autres sont laissées telles quelles : une prestation
-- renommée entre-temps serait sinon recréée sous son ancien nom.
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
     WHERE NOT EXISTS (
       SELECT 1 FROM "pec"."prestataire_prestations" l
        WHERE l."prestataire_id" = p."id" AND l."created_at" >= p."updated_at"
     )
  ) s
 WHERE cle <> ''
 ORDER BY prestataire_id, cle, nom;

-- Le journal est suspendu : il attribuerait la reprise au dernier utilisateur.
ALTER TABLE "pec"."prestations" DISABLE TRIGGER "journaliser";
ALTER TABLE "pec"."prestataire_prestations" DISABLE TRIGGER "journaliser";

INSERT INTO "pec"."prestations" ("nom", "cle")
SELECT nom, cle
  FROM (SELECT DISTINCT ON (cle) cle, nom FROM reprise_prestations ORDER BY cle, prestataire_id) d
 ORDER BY cle
ON CONFLICT DO NOTHING;

DELETE FROM "pec"."prestataire_prestations" l
 WHERE l."prestataire_id" IN (SELECT prestataire_id FROM reprise_prestations);

INSERT INTO "pec"."prestataire_prestations" ("prestataire_id", "prestation_id")
SELECT r.prestataire_id, p."id"
  FROM reprise_prestations r
  JOIN "pec"."prestations" p
    ON p."cle" = r.cle AND p."suppressionStatut" IS DISTINCT FROM 'rejete';

ALTER TABLE "pec"."prestations" ENABLE TRIGGER "journaliser";
ALTER TABLE "pec"."prestataire_prestations" ENABLE TRIGGER "journaliser";

DROP TABLE reprise_prestations;
DROP FUNCTION pg_temp.cle_prestation(text);

ALTER TABLE "pec"."prestataires" DROP COLUMN "liste_prestation";
