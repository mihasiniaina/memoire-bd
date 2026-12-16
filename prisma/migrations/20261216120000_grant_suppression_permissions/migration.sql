-- Permissions du circuit des demandes de suppression, données au rôle ADMIN
-- sans attendre seed:securite. Idempotent.
INSERT INTO "securite"."permissions" ("code", "nom", "description", "module", "updated_at")
VALUES
    ('suppression.demander', 'Demander une suppression',
     'Demander la suppression logique d’un élément et de ses éléments dépendants, et annuler ses propres demandes.',
     'suppression', CURRENT_TIMESTAMP),
    ('suppression.approuver', 'Approuver ou rejeter une suppression',
     'Approuver ou rejeter les demandes de suppression des autres utilisateurs.',
     'suppression', CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "securite"."role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id"
FROM "securite"."roles" r
CROSS JOIN "securite"."permissions" p
WHERE r."code" = 'ADMIN' AND p."code" IN ('suppression.demander', 'suppression.approuver')
ON CONFLICT DO NOTHING;
