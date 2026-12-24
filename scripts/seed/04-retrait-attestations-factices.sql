-- Retire les attestations factices de 03-attestations-factices.sql (numéros > 900000).
-- Les vraies attestations et le journal ne changent pas.
BEGIN;
ALTER TABLE pec.attestations DISABLE TRIGGER journaliser;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM suppression.elements_demande_suppression
             WHERE active AND lower(modele) = 'attestation' AND identifiant::int > 900000) THEN
    RAISE EXCEPTION 'Une attestation factice a une demande de suppression en cours : traitez-la d''abord.';
  END IF;
END $$;
DELETE FROM pec.attestations WHERE id > 900000;
ALTER TABLE pec.attestations ENABLE TRIGGER journaliser;
COMMIT;
