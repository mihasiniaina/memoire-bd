-- Le journal garde aussi la trace des permissions d'un rôle et des rôles d'un groupe.
SELECT "journalisation"."activer"('"securite"."role_permissions"');
SELECT "journalisation"."activer"('"securite"."groupe_roles"');
