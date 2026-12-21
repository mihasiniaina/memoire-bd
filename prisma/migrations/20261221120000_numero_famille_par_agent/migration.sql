-- Numéro de conjoint et d'enfant : rang dans la famille de l'agent (1, 2…)
-- au lieu d'un compteur global. L'IDP n'accepte que 2 chiffres : un compteur
-- global bloquait toute création au-delà du 99e enfant (ou conjoint) de la base.
-- Les numéros existants sont conservés ; l'application calcule les suivants
-- (plus grand numéro de l'agent + 1).

DROP INDEX IF EXISTS "personnel"."conjoints_num_conjoint_key";
DROP INDEX IF EXISTS "personnel"."enfants_num_enfant_key";

ALTER TABLE "personnel"."conjoints" ALTER COLUMN "num_conjoint" DROP DEFAULT;
ALTER TABLE "personnel"."enfants" ALTER COLUMN "num_enfant" DROP DEFAULT;

DROP SEQUENCE IF EXISTS "personnel"."conjoints_num_conjoint_seq";
DROP SEQUENCE IF EXISTS "personnel"."enfants_num_enfant_seq";
