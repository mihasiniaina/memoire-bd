-- Permissions d'abonnement aux notifications, données au rôle ADMIN
-- sans attendre seed:securite. Idempotent.
INSERT INTO "securite"."permissions" ("code", "nom", "description", "module", "updated_at")
VALUES
    ('notifications.personnel', 'Notifications : personnel',
     'Être notifié des ajouts et modifications d’agents et de familles d’agents.',
     'notification', CURRENT_TIMESTAMP),
    ('notifications.prise_en_charge', 'Notifications : prise en charge',
     'Être notifié des bénéficiaires et des demandes et modifications d’attestations.',
     'notification', CURRENT_TIMESTAMP),
    ('notifications.prestataires', 'Notifications : prestataires',
     'Être notifié des ajouts et modifications de prestataires.',
     'notification', CURRENT_TIMESTAMP),
    ('notifications.referentiels', 'Notifications : référentiels',
     'Être notifié des changements de catégories, structures et lieux.',
     'notification', CURRENT_TIMESTAMP),
    ('notifications.securite', 'Notifications : sécurité',
     'Être notifié des changements d’utilisateurs, de rôles et de groupes.',
     'notification', CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "securite"."role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id"
FROM "securite"."roles" r
CROSS JOIN "securite"."permissions" p
WHERE r."code" = 'ADMIN' AND p."module" = 'notification'
ON CONFLICT DO NOTHING;
