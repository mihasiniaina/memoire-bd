DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "utilisateur"."utilisateur"
    WHERE "id" = 0
      AND (
        "nom" <> 'SYSTEME'
        OR "keycloak_id" IS NOT NULL
        OR "email" IS NOT NULL
        OR "profil" IS NOT NULL
      )
  ) THEN
    RAISE EXCEPTION 'Utilisateur id=0 is already assigned to a non-SYSTEME account';
  END IF;

  INSERT INTO "utilisateur"."utilisateur" ("id", "nom", "actif")
  VALUES (0, 'SYSTEME', true)
  ON CONFLICT ("id") DO UPDATE SET "actif" = EXCLUDED."actif";
END
$$;
