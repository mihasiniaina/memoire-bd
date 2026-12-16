-- Reprise des lignes déjà en attente de suppression (ancien circuit, sans
-- demande). Une fois les lignes en attente masquées, elles ne seraient plus
-- traitables : chacune devient une demande à son nom, au compte système (0),
-- que l'approbateur pourra approuver ou rejeter.
DO $$
DECLARE
  cible RECORD;
  ligne RECORD;
  nouvelle_demande INTEGER;
BEGIN
  FOR cible IN
    SELECT * FROM (VALUES
      ('identifiant', 'personnes',                   'personne',                   'id',             'Personne'),
      ('personnel',   'agents',                      'agent',                      'id',             'Agent'),
      ('personnel',   'famille_agents',              'familleAgent',               'id',             'Membre de la famille'),
      ('personnel',   'conjoints',                   'conjoint',                   'id',             'Conjoint'),
      ('personnel',   'enfants',                     'enfant',                     'id',             'Enfant'),
      ('pec',         'beneficiaires',               'beneficiaire',               'id',             'Bénéficiaire'),
      ('pec',         'attestations',                'attestation',                'id',             'Attestation'),
      ('personnel',   'categories_agents',           'categorieAgent',             'id',             'Catégorie d’agent'),
      ('personnel',   'structure_organisationnelle', 'structureOrganisationnelle', 'id',             'Structure organisationnelle'),
      ('personnel',   'agences',                     'agence',                     'code_agence',    'Agence'),
      ('personnel',   'directions',                  'direction',                  'code_direction', 'Direction'),
      ('personnel',   'services',                    'service',                    'code_service',   'Service'),
      ('pec',         'prestataires',                'prestataire',                'id',             'Prestataire'),
      ('pec',         'lieux',                       'lieu',                       'id',             'Lieu'),
      ('pec',         'categories_prestataire',      'categoriePrestataire',       'id',             'Catégorie de prestataire')
    ) AS t(schema_cible, table_cible, modele, cle, type_libelle)
  LOOP
    FOR ligne IN EXECUTE format(
      'SELECT %I::text AS identifiant FROM %I.%I WHERE "suppressionStatut" = ''en_attente''',
      cible.cle, cible.schema_cible, cible.table_cible
    )
    LOOP
      INSERT INTO "suppression"."demandes_suppression"
        ("racine_modele", "racine_identifiant", "racine_libelle", "avec_filles", "motif", "demandee_par")
      VALUES (
        cible.modele,
        ligne.identifiant,
        cible.type_libelle || ' ' || ligne.identifiant,
        false,
        'Reprise d’une demande antérieure au circuit des demandes de suppression.',
        0
      )
      RETURNING "id" INTO nouvelle_demande;

      INSERT INTO "suppression"."elements_demande_suppression"
        ("demande_id", "modele", "identifiant", "role", "libelle")
      VALUES (
        nouvelle_demande,
        cible.modele,
        ligne.identifiant,
        'racine',
        cible.type_libelle || ' ' || ligne.identifiant
      );
    END LOOP;
  END LOOP;
END $$;
