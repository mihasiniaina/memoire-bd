-- La migration 20261018083045 a supprimé la colonne "fonction_id" : PostgreSQL a
-- supprimé avec elle la contrainte "chk_agent_affectation", qui n'était plus vérifiée.
-- On la rétablit sur la nouvelle colonne "fonction".

-- Un retraité n'a ni structure ni fonction (même règle que la mise à la retraite).
UPDATE "personnel"."agents"
SET "structure_orga_id" = NULL, "fonction" = NULL
WHERE "agent_type" = 'agent_retraite'
  AND ("structure_orga_id" IS NOT NULL OR "fonction" IS NOT NULL);

ALTER TABLE "personnel"."agents" ADD CONSTRAINT "chk_agent_affectation" CHECK (
  CASE "agent_type"
    WHEN 'agent_actif' THEN
      "structure_orga_id" IS NOT NULL
      AND "fonction" IS NOT NULL
    ELSE
      "structure_orga_id" IS NULL
      AND "fonction" IS NULL
  END
);
