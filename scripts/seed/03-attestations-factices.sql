-- 600 attestations factices sur les 12 derniers mois, pour les statistiques.
-- Numéros 900001 à 900600. Rejouable : le jeu précédent est remplacé.
-- Jamais en production. Retrait : 04-retrait-attestations-factices.sql.
BEGIN;
SET LOCAL TIME ZONE 'UTC';

-- Le journal ne s'efface pas : il est suspendu, et rétabli même en cas d'erreur (ROLLBACK).
ALTER TABLE pec.attestations DISABLE TRIGGER journaliser;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM suppression.elements_demande_suppression
             WHERE active AND lower(modele) = 'attestation' AND identifiant::int > 900000) THEN
    RAISE EXCEPTION 'Une attestation factice a une demande de suppression en cours : traitez-la d''abord.';
  END IF;
END $$;
DELETE FROM pec.attestations WHERE id > 900000;

-- Tirage reproductible entre 0 et 1 : même numéro et même usage, même valeur.
CREATE FUNCTION pg_temp.tirage(n bigint, usage text) RETURNS float8 LANGUAGE sql IMMUTABLE AS
$$ SELECT ('x' || substr(md5(n || ':' || usage), 1, 8))::bit(32)::bigint / 4294967296.0 $$;

-- Prestations couvertes, avec un poids : certaines sont plus demandées.
CREATE TEMP TABLE offre ON COMMIT DROP AS
SELECT prestataire_id, prestation_id, nom, refus, retard,
       sum(poids) OVER (ORDER BY prestataire_id, prestation_id) - poids AS debut,
       sum(poids) OVER (ORDER BY prestataire_id, prestation_id) AS fin,
       sum(poids) OVER () AS total
FROM (
  SELECT pp.prestataire_id, pp.prestation_id, p.nom,
         coalesce(t.poids, 1) * (1 + floor(3 * pg_temp.tirage(pp.prestataire_id, 'prestataire'))) AS poids,
         coalesce(t.refus, 0.15) AS refus, coalesce(t.retard, 0.12) AS retard
  FROM pec.prestataire_prestations pp
  JOIN pec.prestations p ON p.id = pp.prestation_id AND p."suppressionStatut" IS NULL
  JOIN pec.prestataires pr ON pr.id = pp.prestataire_id AND pr."suppressionStatut" IS NULL
  LEFT JOIN (VALUES ('Consultation', 5, 0.10, 0.08), ('Médicaments', 4, 0.14, 0.10),
                    ('Analyses biologiques', 3, 0.14, 0.12), ('Soins dentaires', 3, 0.32, 0.22),
                    ('Radiologie', 2, 0.18, 0.12), ('Hospitalisation', 2, 0.16, 0.10),
                    ('Chirurgie', 1, 0.30, 0.25)) t(nom, poids, refus, retard) ON t.nom = p.nom
) o;

CREATE TEMP TABLE patient ON COMMIT DROP AS
SELECT idp, row_number() OVER (ORDER BY md5(idp)) - 1 AS rang, count(*) OVER () AS total
FROM pec.beneficiaires WHERE "suppressionStatut" IS NULL;

CREATE TEMP TABLE motif ON COMMIT DROP AS
SELECT id, row_number() OVER (ORDER BY id) - 1 AS rang, count(*) OVER () AS total FROM pec.motifs_refus;

WITH demande AS (
  -- Du plus ancien à hier, un peu plus de demandes sur les derniers mois.
  SELECT n, current_date - 1 - floor(365 * power(pg_temp.tirage(n, 'jour'), 1.15))::int AS jour,
         interval '5 hours' + pg_temp.tirage(n, 'heure') * interval '8 hours' AS heure
  FROM generate_series(1, 900) n
), ouvrable AS (
  -- Samedi et dimanche ramenés au vendredi.
  SELECT n, (jour - greatest(extract(isodow FROM jour)::int - 5, 0)) AS jour, heure FROM demande
), choix AS (
  SELECT d.n, d.jour + d.heure AS creation, d.jour + floor(8 * pg_temp.tirage(d.n, 'pec'))::int AS jour_pec,
         b.idp, o.prestataire_id, o.refus, o.retard,
         CASE WHEN a.ancien THEN NULL ELSE o.prestation_id END AS prestation_id,
         CASE WHEN a.ancien THEN (ARRAY['Kinésithérapie', 'Lunettes', 'Soins divers'])[1 + d.n % 3] ELSE o.nom END AS nature
  FROM ouvrable d
  CROSS JOIN LATERAL (SELECT pg_temp.tirage(d.n, 'ancien') < 0.035 AS ancien) a
  JOIN offre o ON pg_temp.tirage(d.n, 'offre') * o.total >= o.debut AND pg_temp.tirage(d.n, 'offre') * o.total < o.fin
  JOIN patient b ON b.rang = floor(power(pg_temp.tirage(d.n, 'patient'), 1.4) * b.total)
), retenue AS (
  -- Mêmes règles que l'application : pas deux demandes identiques.
  SELECT DISTINCT ON (idp, prestataire_id, jour_pec, nature) * FROM choix
  ORDER BY idp, prestataire_id, jour_pec, nature, n
), numerotee AS (
  SELECT *, row_number() OVER (ORDER BY creation, n) AS rang
  FROM (SELECT * FROM retenue ORDER BY n LIMIT 600) r
), decision AS (
  SELECT *,
         CASE WHEN creation::date > current_date - 40 AND pg_temp.tirage(n, 'attente') < 0.7 THEN 'en_attente'
              WHEN pg_temp.tirage(n, 'refus') < refus THEN 'refusee' ELSE 'validee' END AS statut,
         CASE WHEN creation + interval '73 hours' < now()
              THEN creation + interval '1 hour' + pg_temp.tirage(n, 'delai') * interval '71 hours'
              ELSE creation + interval '1 hour' END AS decidee_le
  FROM numerotee
), validite AS (
  -- Validité de 30 jours, au jour d'Antananarivo (UTC+3).
  SELECT *, (decidee_le + interval '3 hours')::date AS jour_validation, pg_temp.tirage(n, 'usage') AS usage FROM decision
), utilisation AS (
  SELECT *, CASE WHEN usage < 0.62 THEN jour_validation + floor(31 * pg_temp.tirage(n, 'jours'))::int
                 WHEN usage < 0.62 + retard THEN jour_validation + 31 + floor(25 * pg_temp.tirage(n, 'jours'))::int
            END AS jour_utilisation
  FROM validite
)
INSERT INTO pec.attestations (id, beneficiaire_id, prestataire_id, prestation_id, nature_prestation, dt_pec, statut,
  dt_validation, dt_expiration, dt_utilisation, dt_refus, motif_refus_id, explication_refus, created_at, updated_at)
SELECT 900000 + u.rang, u.idp, u.prestataire_id, u.prestation_id, u.nature, u.jour_pec, u.statut::pec.statut_attestation,
       CASE WHEN u.statut = 'validee' THEN u.decidee_le END,
       CASE WHEN u.statut = 'validee' THEN u.jour_validation + 30 END,
       CASE WHEN u.statut = 'validee' AND u.jour_utilisation < current_date THEN u.jour_utilisation END,
       CASE WHEN u.statut = 'refusee' THEN u.decidee_le END,
       m.id,
       CASE WHEN m.id IS NOT NULL AND pg_temp.tirage(u.n, 'explication') < 0.3 THEN 'Donnée factice.' END,
       u.creation,
       CASE WHEN u.statut = 'en_attente' THEN u.creation ELSE u.decidee_le END
FROM utilisation u
-- Un refus sur six reste sans motif (« Non renseigné »).
LEFT JOIN motif m ON u.statut = 'refusee' AND pg_temp.tirage(u.n, 'sans motif') >= 1 / 6.0
                 AND m.rang = floor(power(pg_temp.tirage(u.n, 'motif'), 1.5) * m.total);

ALTER TABLE pec.attestations ENABLE TRIGGER journaliser;
COMMIT;

SELECT statut, count(*) AS attestations, count(dt_utilisation) AS utilisees, count(*) - count(prestation_id) AS non_rattachees
FROM pec.attestations WHERE id > 900000 GROUP BY ROLLUP (statut) ORDER BY statut;
