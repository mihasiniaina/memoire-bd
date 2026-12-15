-- Grant the journal consultation permission without waiting for seed:securite.
-- Idempotent: the seed upserts the same permission and resyncs the ADMIN role.

INSERT INTO "securite"."permissions" ("code", "nom", "description", "module", "updated_at")
VALUES (
    'journal.lire',
    'Consulter le journal des actions',
    'Consulter et exporter en PDF l’historique des actions effectuées sur les données métier.',
    'journal',
    CURRENT_TIMESTAMP
)
ON CONFLICT ("code") DO NOTHING;

-- ADMIN holds the whole catalogue; no-op when the role is not seeded yet.
INSERT INTO "securite"."role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id"
FROM "securite"."roles" r
CROSS JOIN "securite"."permissions" p
WHERE r."code" = 'ADMIN' AND p."code" = 'journal.lire'
ON CONFLICT DO NOTHING;
