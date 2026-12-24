-- Permissions du référentiel des prestations, données au rôle ADMIN sans
-- attendre seed:securite. Idempotent.
INSERT INTO "securite"."permissions" ("code", "nom", "description", "module", "updated_at")
VALUES
    ('prestations.lire', 'Consulter les prestations',
     'Consulter les données du module prestations.', 'prestations', CURRENT_TIMESTAMP),
    ('prestations.creer', 'Créer les prestations',
     'Créer des données dans le module prestations.', 'prestations', CURRENT_TIMESTAMP),
    ('prestations.modifier', 'Modifier les prestations',
     'Modifier les données du module prestations.', 'prestations', CURRENT_TIMESTAMP),
    ('prestations.supprimer', 'Supprimer les prestations',
     'Demander la suppression des données du module prestations.', 'prestations', CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "securite"."role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id"
FROM "securite"."roles" r
CROSS JOIN "securite"."permissions" p
WHERE r."code" = 'ADMIN' AND p."module" = 'prestations'
ON CONFLICT DO NOTHING;
