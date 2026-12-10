DROP SCHEMA IF EXISTS "facturation" CASCADE;
DROP SCHEMA IF EXISTS "acte" CASCADE;

DROP TABLE IF EXISTS "pec"."regle";
DROP TYPE IF EXISTS "pec"."TypeRegle";
DROP TYPE IF EXISTS "pec"."AgentConcerne";

ALTER TABLE IF EXISTS "securite"."roles"
  DROP COLUMN IF EXISTS "role_facturation";
ALTER TABLE IF EXISTS "utilisateur"."utilisateur"
  DROP COLUMN IF EXISTS "role";
DROP TYPE IF EXISTS "utilisateur"."role_utilisateur";
