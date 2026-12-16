-- S5 : un prestataire supprimé ne bloque plus la création d'un autre
-- prestataire avec le même NIF ou le même STAT.
--
-- Une ligne en attente de suppression garde ses numéros : la demande peut
-- encore être rejetée et la ligne redevenir active.
--
-- Les autres identifiants uniques restent uniques sur toutes les lignes :
-- `agents.matricule`, `beneficiaires.idp` et `categories_agents.code_category`
-- sont la cible de clés étrangères, qu'un index partiel ne peut pas porter, et
-- un matricule ou un IDP reste attaché à l'historique de la personne.

DROP INDEX "pec"."prestataires_nif_key";
DROP INDEX "pec"."prestataires_stat_key";

CREATE UNIQUE INDEX "prestataires_nif_key"
    ON "pec"."prestataires" ("nif")
    WHERE "suppressionStatut" IS DISTINCT FROM 'rejete';

CREATE UNIQUE INDEX "prestataires_stat_key"
    ON "pec"."prestataires" ("stat")
    WHERE "suppressionStatut" IS DISTINCT FROM 'rejete';
