-- Une invitation restait « expirée », « envoyée » ou « en échec » quand la personne
-- s'était connectée après l'expiration ou après un changement d'adresse (DRO-3).
-- Reprise technique : elle ne doit pas apparaître dans le journal des actions.
ALTER TABLE "securite"."invitations" DISABLE TRIGGER "journaliser";
UPDATE "securite"."invitations" i
SET "statut" = 'acceptee',
    "acceptee_le" = coalesce(i."acceptee_le", u."premiere_connexion_le"),
    "derniere_erreur" = NULL
FROM "utilisateur"."utilisateur" u
WHERE u."id" = i."utilisateur_id"
  AND u."premiere_connexion_le" IS NOT NULL
  AND i."statut" IN ('en_attente', 'envoyee', 'expiree', 'echec');
ALTER TABLE "securite"."invitations" ENABLE TRIGGER "journaliser";
