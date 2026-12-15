-- Journalisation des écritures sur les tables métier.
--
-- Une fonction trigger générique (journalisation.tracer) enregistre chaque
-- INSERT / UPDATE / DELETE dans journalisation.journal_actions. Elle est
-- attachée aux tables par journalisation.activer(regclass), qui lui transmet
-- les colonnes de clé primaire.
--
-- Contexte transmis par l'application (facultatif, local à la transaction) :
--   journal.action  libellé métier (@ActionMetier)
--   journal.acteur  utilisateur, utilisé seulement pour un DELETE
-- Pour INSERT et UPDATE, l'acteur est la colonne updated_by de la ligne.

-- ---------------------------------------------------------------------------
-- Journal en ajout seul
-- ---------------------------------------------------------------------------
CREATE FUNCTION "journalisation"."interdire_modification"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Le journal des actions est en ajout seul (% refusé).', TG_OP
    USING ERRCODE = 'insufficient_privilege';
END;
$$;

CREATE TRIGGER "journal_ajout_seul"
  BEFORE UPDATE OR DELETE ON "journalisation"."journal_actions"
  FOR EACH ROW EXECUTE FUNCTION "journalisation"."interdire_modification"();

CREATE TRIGGER "journal_sans_truncate"
  BEFORE TRUNCATE ON "journalisation"."journal_actions"
  FOR EACH STATEMENT EXECUTE FUNCTION "journalisation"."interdire_modification"();

-- ---------------------------------------------------------------------------
-- Fonction trigger générique
-- ---------------------------------------------------------------------------
CREATE FUNCTION "journalisation"."tracer"()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_ancien      jsonb := CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN to_jsonb(OLD) END;
  v_nouveau     jsonb := CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN to_jsonb(NEW) END;
  v_ligne       jsonb := coalesce(to_jsonb(NEW), to_jsonb(OLD));
  v_operation   "journalisation"."operation_journal";
  v_champs      text[] := ARRAY[]::text[];
  v_identifiant text;
  v_statut_avant text;
  v_statut_apres text;
BEGIN
  -- Clé primaire (colonnes passées par journalisation.activer), jointe par ':'.
  SELECT string_agg(v_ligne ->> cle, ':' ORDER BY rang)
    INTO v_identifiant
    FROM unnest(TG_ARGV) WITH ORDINALITY AS t(cle, rang);

  IF TG_OP = 'INSERT' THEN
    v_operation := 'CREATION';
  ELSIF TG_OP = 'DELETE' THEN
    v_operation := 'SUPPRESSION_PHYSIQUE';
  ELSE
    -- Colonnes réellement modifiées, hors colonnes techniques d'audit.
    SELECT coalesce(array_agg(n.key ORDER BY n.key), ARRAY[]::text[])
      INTO v_champs
      FROM jsonb_each(v_nouveau) AS n
     WHERE n.key NOT IN ('updated_at', 'updated_by')
       AND n.value IS DISTINCT FROM v_ancien -> n.key;

    -- Mise à jour sans changement métier : rien à journaliser.
    IF cardinality(v_champs) = 0 THEN
      RETURN NULL;
    END IF;

    -- Suppression logique avec approbation (colonne "suppressionStatut").
    v_statut_avant := v_ancien ->> 'suppressionStatut';
    v_statut_apres := v_nouveau ->> 'suppressionStatut';
    v_operation := CASE
      WHEN v_statut_avant IS NULL AND v_statut_apres = 'en_attente'
        THEN 'DEMANDE_SUPPRESSION'
      WHEN v_statut_avant = 'en_attente' AND v_statut_apres = 'rejete'
        THEN 'SUPPRESSION_APPROUVEE'
      WHEN v_statut_avant = 'en_attente' AND v_statut_apres IS NULL
        THEN 'SUPPRESSION_REFUSEE'
      ELSE 'MODIFICATION'
    END::"journalisation"."operation_journal";
  END IF;

  INSERT INTO "journalisation"."journal_actions" (
    "schema_cible", "table_cible", "identifiant_ligne", "operation",
    "action_metier", "anciennes_valeurs", "nouvelles_valeurs",
    "champs_modifies", "transaction_id", "utilisateur_id"
  ) VALUES (
    TG_TABLE_SCHEMA,
    TG_TABLE_NAME,
    coalesce(v_identifiant, ''),
    v_operation,
    nullif(current_setting('journal.action', true), ''),
    v_ancien,
    v_nouveau,
    v_champs,
    txid_current(),
    coalesce(
      CASE WHEN TG_OP <> 'DELETE' THEN (v_nouveau ->> 'updated_by')::integer END,
      nullif(current_setting('journal.acteur', true), '')::integer,
      0 -- utilisateur technique SYSTEME
    )
  );

  RETURN NULL;
END;
$$;

-- ---------------------------------------------------------------------------
-- Activation / désactivation par table
-- ---------------------------------------------------------------------------
CREATE FUNCTION "journalisation"."activer"(p_table regclass)
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  v_cles text;
BEGIN
  SELECT string_agg(quote_literal(a.attname), ', ' ORDER BY k.rang)
    INTO v_cles
    FROM pg_index i
    CROSS JOIN LATERAL unnest(i.indkey::int2[]) WITH ORDINALITY AS k(attnum, rang)
    JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum
   WHERE i.indrelid = p_table AND i.indisprimary;

  IF v_cles IS NULL THEN
    RAISE EXCEPTION 'La table % n''a pas de clé primaire : journalisation impossible.', p_table;
  END IF;

  EXECUTE format('DROP TRIGGER IF EXISTS journaliser ON %s', p_table);
  EXECUTE format(
    'CREATE TRIGGER journaliser AFTER INSERT OR UPDATE OR DELETE ON %s '
    'FOR EACH ROW EXECUTE FUNCTION "journalisation"."tracer"(%s)',
    p_table, v_cles
  );
END;
$$;

CREATE FUNCTION "journalisation"."desactiver"(p_table regclass)
RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
  EXECUTE format('DROP TRIGGER IF EXISTS journaliser ON %s', p_table);
END;
$$;

-- ---------------------------------------------------------------------------
-- Tables métier journalisées (mêmes tables que l'audit createdBy/updatedBy)
-- Pour journaliser une nouvelle table : SELECT journalisation.activer('schema.table');
-- ---------------------------------------------------------------------------
SELECT "journalisation"."activer"('"identifiant"."personnes"');
SELECT "journalisation"."activer"('"personnel"."agents"');
SELECT "journalisation"."activer"('"personnel"."categories_agents"');
SELECT "journalisation"."activer"('"personnel"."directions"');
SELECT "journalisation"."activer"('"personnel"."services"');
SELECT "journalisation"."activer"('"personnel"."famille_agents"');
SELECT "journalisation"."activer"('"personnel"."conjoints"');
SELECT "journalisation"."activer"('"personnel"."enfants"');
SELECT "journalisation"."activer"('"personnel"."structure_organisationnelle"');
SELECT "journalisation"."activer"('"personnel"."agences"');
SELECT "journalisation"."activer"('"pec"."prestataires"');
SELECT "journalisation"."activer"('"pec"."lieux"');
SELECT "journalisation"."activer"('"pec"."categories_prestataire"');
SELECT "journalisation"."activer"('"pec"."beneficiaires"');
SELECT "journalisation"."activer"('"pec"."attestations"');
SELECT "journalisation"."activer"('"utilisateur"."utilisateur"');
SELECT "journalisation"."activer"('"securite"."roles"');
SELECT "journalisation"."activer"('"securite"."groupes"');
SELECT "journalisation"."activer"('"securite"."invitations"');
