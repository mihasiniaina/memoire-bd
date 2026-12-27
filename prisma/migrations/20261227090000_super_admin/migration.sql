-- Super administrateur : titre porté par le compte, distinct des rôles métier.
-- Un seul titulaire « principal » ; il est désigné par `npm run seed:securite`.
CREATE TYPE "utilisateur"."niveau_super_admin" AS ENUM ('simple', 'principal');

ALTER TABLE "utilisateur"."utilisateur"
  ADD COLUMN "super_admin" "utilisateur"."niveau_super_admin",
  ADD COLUMN "premiere_connexion_le" TIMESTAMP(3);

-- Un seul principal, et jamais désactivé.
CREATE UNIQUE INDEX "utilisateur_super_admin_principal_uniq"
  ON "utilisateur"."utilisateur" ("super_admin") WHERE "super_admin" = 'principal';
ALTER TABLE "utilisateur"."utilisateur"
  ADD CONSTRAINT "utilisateur_principal_actif_chk"
  CHECK ("super_admin" IS DISTINCT FROM 'principal' OR "actif");

-- Première connexion des comptes existants, d'après leurs traces. Reprise
-- technique : elle ne doit pas apparaître dans le journal des actions.
ALTER TABLE "utilisateur"."utilisateur" DISABLE TRIGGER "journaliser";
UPDATE "utilisateur"."utilisateur" u
SET "premiere_connexion_le" = t."le"
FROM (
  SELECT "id", min("le") AS "le" FROM (
    SELECT "utilisateur_id" AS "id", "created_at" AS "le" FROM "securite"."sessions"
    UNION ALL
    SELECT "utilisateur_id", coalesce("acceptee_le", "updated_at")
      FROM "securite"."invitations" WHERE "statut" = 'acceptee'
    UNION ALL
    SELECT "utilisateur_id", "date_action" AT TIME ZONE 'UTC'
      FROM "journalisation"."journal_actions"
  ) traces
  GROUP BY "id"
) t
WHERE t."id" = u."id" AND u."id" <> 0;
ALTER TABLE "utilisateur"."utilisateur" ENABLE TRIGGER "journaliser";

-- Gérer les rôles, les groupes et les droits ne s'obtient plus par un rôle.
DELETE FROM "securite"."permissions" WHERE "code" IN (
  'roles.creer', 'roles.modifier', 'roles.supprimer', 'roles.permissions.gerer',
  'groupes.creer', 'groupes.modifier', 'groupes.supprimer',
  'groupes.membres.gerer', 'groupes.roles.gerer',
  'utilisateurs.roles.gerer', 'utilisateurs.groupes.gerer'
);

-- Le journal garde la trace des droits donnés ou retirés à une personne.
SELECT "journalisation"."activer"('"securite"."utilisateur_roles"');
SELECT "journalisation"."activer"('"securite"."groupe_membres"');
