-- D14 : un lieu ou une catégorie de prestataire ne peut pas exister deux fois
-- sous le même nom (casse et espaces de bord ignorés). L'API le vérifie déjà
-- (409) ; l'index le garantit aussi face à deux créations simultanées.
--
-- Comme pour les NIF/STAT des prestataires, une ligne supprimée (rejete) ne
-- bloque plus son nom.
--
-- Avant de poser les contraintes, les données existantes sont remises
-- d'aplomb sans rien supprimer : espaces de bord retirés, nom vide remplacé,
-- nom tronqué à 100 caractères, et doublons renommés « <nom> (doublon <id>) »
-- en gardant intact le plus ancien.

DO $$
DECLARE
  t text;
  libelle text;
BEGIN
  FOREACH t IN ARRAY ARRAY['lieux', 'categories_prestataire'] LOOP
    libelle := CASE t WHEN 'lieux' THEN 'Lieu' ELSE 'Catégorie' END;

    EXECUTE format('UPDATE pec.%I SET nom = btrim(nom) WHERE nom <> btrim(nom)', t);
    EXECUTE format(
      'UPDATE pec.%I SET nom = %L || '' sans nom '' || id WHERE nom = ''''', t, libelle);
    EXECUTE format('UPDATE pec.%I SET nom = left(nom, 80) WHERE length(nom) > 100', t);
    EXECUTE format($q$
      UPDATE pec.%1$I AS x
         SET nom = left(x.nom, 80) || ' (doublon ' || x.id || ')'
        FROM (
          SELECT id,
                 row_number() OVER (PARTITION BY lower(nom) ORDER BY id) AS rang
            FROM pec.%1$I
           WHERE "suppressionStatut" IS DISTINCT FROM 'rejete'
        ) AS d
       WHERE d.id = x.id AND d.rang > 1
    $q$, t);
  END LOOP;
END $$;

ALTER TABLE "pec"."lieux"
  ADD CONSTRAINT "chk_lieu_nom"
  CHECK (nom = btrim(nom) AND nom <> '' AND length(nom) <= 100);

ALTER TABLE "pec"."categories_prestataire"
  ADD CONSTRAINT "chk_categorie_prestataire_nom"
  CHECK (nom = btrim(nom) AND nom <> '' AND length(nom) <= 100);

CREATE UNIQUE INDEX "lieux_nom_uniq"
    ON "pec"."lieux" (lower("nom"))
    WHERE "suppressionStatut" IS DISTINCT FROM 'rejete';

CREATE UNIQUE INDEX "categories_prestataire_nom_uniq"
    ON "pec"."categories_prestataire" (lower("nom"))
    WHERE "suppressionStatut" IS DISTINCT FROM 'rejete';
