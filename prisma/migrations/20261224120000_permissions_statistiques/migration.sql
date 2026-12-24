-- Droits de lecture des statistiques, donnés au rôle ADMIN sans attendre
-- seed:securite. Idempotent.
INSERT INTO "securite"."permissions" ("code", "nom", "description", "module", "updated_at")
VALUES
    ('statistiques.lire', 'Consulter les statistiques',
     'Consulter les statistiques générales des attestations et des prestataires, sans donnée nominative.',
     'statistiques', CURRENT_TIMESTAMP),
    ('statistiques.beneficiaires', 'Consulter les statistiques par bénéficiaire',
     'Voir les prestations demandées par chaque bénéficiaire, et chez quels prestataires (données de santé).',
     'statistiques', CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "securite"."role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id"
FROM "securite"."roles" r
CROSS JOIN "securite"."permissions" p
WHERE r."code" = 'ADMIN' AND p."code" IN ('statistiques.lire', 'statistiques.beneficiaires')
ON CONFLICT DO NOTHING;
