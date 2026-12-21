-- Seed des référentiels sans fichier (catégorie A).
-- Rejouable : ON CONFLICT DO NOTHING sur les clés naturelles.
-- Journalisé au nom de l'utilisateur technique SYSTEME (id 0).
BEGIN;
SELECT set_config('journal.action', 'Seed : référentiels', true),
       set_config('journal.acteur', '0', true);

-- Structures : 4 directions, 8 agences
INSERT INTO personnel.structure_organisationnelle (id, structure_organisationnelle_type) VALUES
  ('DG','direction'),('DRH','direction'),('DSI','direction'),('DAF','direction'),
  ('AG-TNR','agence'),('AG-TMM','agence'),('AG-MJN','agence'),('AG-FIA','agence'),
  ('AG-TLE','agence'),('AG-DIE','agence'),('AG-ABE','agence'),('AG-MOR','agence')
ON CONFLICT DO NOTHING;

INSERT INTO personnel.directions (code_direction, nom) VALUES
  ('DG','Direction Générale'),
  ('DRH','Direction des Ressources Humaines'),
  ('DSI','Direction des Systèmes d''Information'),
  ('DAF','Direction Administrative et Financière')
ON CONFLICT DO NOTHING;

INSERT INTO personnel.agences (code_agence, nom_agence) VALUES
  ('AG-TNR','Agence Antananarivo'),('AG-TMM','Agence Toamasina'),('AG-MJN','Agence Mahajanga'),
  ('AG-FIA','Agence Fianarantsoa'),('AG-TLE','Agence Toliara'),('AG-DIE','Agence Antsiranana'),
  ('AG-ABE','Agence Antsirabe'),('AG-MOR','Agence Morondava')
ON CONFLICT DO NOTHING;

INSERT INTO personnel.services (code_service, nom, code_direction) VALUES
  ('DG-SEC','Secrétariat général','DG'),('DG-AUD','Audit interne','DG'),
  ('DRH-PAIE','Paie','DRH'),('DRH-SOC','Affaires sociales','DRH'),('DRH-FORM','Formation','DRH'),
  ('DSI-DEV','Développement','DSI'),('DSI-INF','Infrastructure','DSI'),
  ('DAF-CPT','Comptabilité','DAF'),('DAF-ACH','Achats','DAF'),('DAF-TRE','Trésorerie','DAF')
ON CONFLICT DO NOTHING;

INSERT INTO personnel.categories_agents (code_category) VALUES
  ('I'),('II'),('III'),('IV'),('HC'),('CADRE')
ON CONFLICT DO NOTHING;

-- Lieux et catégories de prestataires : pas de clé unique, on insère les absents.
INSERT INTO pec.lieux (nom)
SELECT v.nom FROM (VALUES ('Antananarivo'),('Toamasina'),('Mahajanga'),('Fianarantsoa'),('Toliara'),('Antsirabe')) v(nom)
WHERE NOT EXISTS (SELECT 1 FROM pec.lieux l WHERE l.nom = v.nom);

INSERT INTO pec.categories_prestataire (nom)
SELECT v.nom FROM (VALUES ('Hôpital'),('Clinique'),('Pharmacie'),('Laboratoire'),('Cabinet dentaire')) v(nom)
WHERE NOT EXISTS (SELECT 1 FROM pec.categories_prestataire c WHERE c.nom = v.nom);

COMMIT;
