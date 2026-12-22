-- C2 : une seule PEC non refusée par bénéficiaire, prestataire, jour et prestation.

-- Doublons existants (données de test) : on garde la plus ancienne, on refuse les autres.
UPDATE "pec"."attestations" a
SET "statut" = 'refusee', "dt_validation" = NULL
WHERE a."statut" <> 'refusee'
  AND EXISTS (
    SELECT 1 FROM "pec"."attestations" b
    WHERE b."statut" <> 'refusee'
      AND b."beneficiaire_id" = a."beneficiaire_id"
      AND b."prestataire_id" = a."prestataire_id"
      AND b."dt_pec"::date = a."dt_pec"::date
      AND lower(btrim(b."nature_prestation")) = lower(btrim(a."nature_prestation"))
      AND b."id" < a."id"
  );

CREATE UNIQUE INDEX "attestations_doublon_uniq" ON "pec"."attestations" (
  "beneficiaire_id",
  "prestataire_id",
  (("dt_pec")::date),
  lower(btrim("nature_prestation"))
) WHERE "statut" <> 'refusee';
