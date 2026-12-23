# 02 — Gestion des données et règles métier (21/12/2026)

J'ai testé en appelant l'API depuis la session Administrateur du navigateur (cookie et jeton CSRF), puis j'ai vérifié le résultat dans l'interface.
Les données de test portent le marqueur `QA5933`.

## Prises en charge (attestations)

| # | Gravité | Constat | Requête / résultat |
|---|---|---|---|
| D1 | **Critique** | Le circuit de validation n'est pas verrouillé côté serveur : une PEC **validée peut être refusée**, et une PEC **refusée peut être validée**. L'interface masque ces boutons, mais un appel direct à l'API passe. | `PATCH /attestations/163/approval` puis `/rejection` → 200 et 200. `PATCH /attestations/166/rejection` puis `/approval` → 200 et 200, et le PDF devient téléchargeable. |
| D2 | Majeur | Valider deux fois de suite réussit et **réécrit `dateValidation`**. La date de décision d'origine est perdue. | 2 × `PATCH /approval` → 200, avec deux dates différentes |
| D3 | **Bloquant** | L'aperçu PNG renvoie **500** pour toutes les attestations, quel que soit leur statut (en attente, validée). | `GET /attestations/{162,163}/preview` → 500 |
| D4 | Majeur | Une date impossible est acceptée et **corrigée en silence** : `2026-02-31` est enregistrée comme `2026-03-03`. | `POST /attestations` → 201 (PEC 165) |
| D5 | Majeur | Une date de PEC lointaine dans le futur (`2099-01-01`) est acceptée. | 201 (PEC 164) |
| D6 | Moyen | `POST /attestations` renvoie **201 sans corps** (pas d'`id`). Le client doit recharger toute la liste pour retrouver la PEC créée. | |
| D7 | Moyen | Création lente : 1,1 à 1,5 s par PEC, probablement à cause de la génération du PDF par Puppeteer pendant la requête. | |
| D8 | Moyen | Champs incohérents entre création et modification : `providerID` à la création, `prestataireID` à la modification. | OpenAPI |
| D9 | Moyen | `PATCH /attestations/{id}` exige `idpBeneficiaire` alors que la documentation OpenAPI indique seul `datePEC` comme obligatoire. Une modification partielle échoue avec 400. | `{"datePEC":"2026-12-20"}` → 400 « idpBeneficiaire must be a string » |
| D10 | Mineur | La liste renvoie `attestationPath` (chemin de stockage interne) et la fiche bénéficiaire complète pour chaque PEC : réponses lourdes et chemins internes exposés. | `GET /attestations` |

## Agents et bénéficiaires

| # | Gravité | Constat | Requête / résultat |
|---|---|---|---|
| D11 | Majeur | Aucune vérification de cohérence sur la date de naissance d'un agent : `2030-01-01` est acceptée (204). L'agent 100041 du seed est né le 19/12/2026. | `PATCH /agents/100041` |
| D12 | Mineur | `GET /agents/{matricule}` met environ 620 ms pour une seule fiche, contre moins de 100 ms pour les autres lectures. | |
| D13 | OK | Recherche par nom protégée contre l'injection SQL (`' OR 1=1--` → `[]`). Agent inconnu → 404. | |
| — | Non testé | Création d'agent, de conjoint ou d'enfant (envoi d'image obligatoire) et mise à la retraite (`/retire`). | |

## Référentiels

| # | Gravité | Constat |
|---|---|---|
| D14 | Majeur | **Doublons acceptés** pour les lieux et les catégories de prestataires (`Ville QA5933` créé deux fois). Les catégories d'agents et les agences refusent bien les doublons (409) : le comportement est incohérent. |
| D15 | Moyen | Pas de suppression des espaces en début et fin de saisie, ni de règle sur les valeurs vides : `"   "` est accepté (lieu 16), `" ville qa5933 "` aussi. L'interface bloque ces cas, mais pas l'API. |
| D16 | Moyen | Pas de longueur maximale : un nom de 5 000 caractères est accepté (lieu 17). |
| D17 | Mineur | `POST /organizational-structures/agencies` renvoie 201 **sans corps**. |
| D18 | Mineur | Messages d'erreur en anglais, renvoyés tels quels à l'utilisateur (« Location not found », « nom should not be empty »). Le module sécurité, lui, répond en français. |

## Demandes de suppression

| # | Gravité | Constat | Requête / résultat |
|---|---|---|---|
| D19 | Majeur | Les erreurs métier remontent en **500** au lieu de 403, 404 ou 409 : approuver sa propre demande, rejeter sa propre demande, créer une demande en double sur la même ligne, prévisualiser un identifiant inexistant. Les règles existent dans le service (`DecisionInterditeError`, `DejaEnDemandeError`, `LigneIntrouvableError`) mais aucun filtre ne les traduit en code HTTP. | `POST /deletion-requests/2/approve` → 500 |
| D20 | Majeur | `GET /deletion-requests/preview?...&avecFilles=false` → **500** sur un agent qui a des éléments dépendants (probablement `FillesActivesError` non traduite). | |
| D21 | Moyen | Une demande de suppression peut être créée sur un lieu utilisé par 4 prestataires (« Antananarivo »). Le blocage n'arriverait qu'à l'approbation, sans prévenir le demandeur. | |
| D22 | OK | Règle des quatre yeux respectée (sur le fond), motif obligatoire, annulation par l'auteur, et l'élément n'est pas supprimé tant que la demande n'est pas approuvée. | |
| — | Non testé | L'approbation effective par un second utilisateur : il faudrait se connecter avec un autre compte. | |

## Données de test laissées en base

Lieux 13 à 19, catégorie prestataire 11-12, catégorie agent 13, agence `A5933`, PEC 163 à 167, rôle `QA_QA5933` (id 5), groupe `G_QA5933` (id 1), observation sur 100041AGT01, date de naissance de l'agent 100041 passée à 2030-01-01, demandes de suppression 2 à 4 (annulées).
