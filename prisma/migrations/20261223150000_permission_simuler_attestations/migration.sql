-- Permission de simuler l'utilisation d'une attestation, donnée au rôle ADMIN
-- sans attendre seed:securite. Idempotent.
INSERT INTO "securite"."permissions" ("code", "nom", "description", "module", "updated_at")
VALUES
    ('attestations.simuler', 'Simuler l’utilisation d’une prise en charge',
     'Enregistrer la date d’utilisation simulée d’une attestation validée.',
     'attestations', CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "securite"."role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id"
FROM "securite"."roles" r
CROSS JOIN "securite"."permissions" p
WHERE r."code" = 'ADMIN' AND p."code" = 'attestations.simuler'
ON CONFLICT DO NOTHING;
