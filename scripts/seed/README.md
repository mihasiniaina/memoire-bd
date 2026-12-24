# Seed de l'application

Le seed suit le type d'entité :

| Catégorie | Entités | Méthode |
|---|---|---|
| A. Données seules | structures, directions, agences, services, catégories d'agents, lieux, catégories de prestataires | `01-referentiels.sql` (SQL direct) |
| B. Avec fichier envoyé | agents, conjoints, enfants, prestataires | `02-metier.mjs` (API, multipart) |
| C. Fichier généré | attestations (PDF à la création) | à créer depuis l'application, ou `03-attestations-factices.sql` (SQL direct, sans PDF) pour les statistiques |
| D. En cascade | bénéficiaires et IDP, notifications, journal, demandes de suppression | jamais insérées directement |

Les cartes (PNG) et les conventions (PDF) sont des fichiers fictifs générés par `fixtures.mjs`.
Les scripts sont rejouables.

## 1. Référentiels

```powershell
Get-Content scripts/seed/01-referentiels.sql | docker exec -i memoire-bd_devcontainer-db-1 sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d cem_db'
```

## 2. Entités métier (API)

1. Se connecter à l'application avec un compte qui a les droits agents, familles et prestataires.
2. Copier la valeur du cookie `cem_session` (outils de développement du navigateur, onglet Application > Cookies).
3. Lancer, l'API étant démarrée :

```powershell
$env:SEED_COOKIE = Read-Host 'cem_session'; node scripts/seed/02-metier.mjs; Remove-Item Env:SEED_COOKIE
```

`SEED_API` change l'URL de l'API (par défaut `http://localhost:3000`).

Le script tourne aussi dans un navigateur connecté, ouvert sur une page de l'API
(par exemple `http://localhost:3000/auth/me`) : importé comme module, il utilise
la session du navigateur et n'a pas besoin de `SEED_COOKIE` (`(await import(url)).main()`).

## 3. Attestations factices (facultatif)

600 attestations sur les 12 derniers mois, numérotées à partir de 900001, pour les statistiques.
Elles apparaissent dans l'application avec les vraies, sans PDF. Le journal est suspendu
pendant l'ajout et le retrait. Le fichier est copié dans le conteneur, car PowerShell abîme les accents
envoyés par `|`. **À ne jamais lancer en production.**

```powershell
docker cp scripts/seed/03-attestations-factices.sql memoire-bd_devcontainer-db-1:/tmp/seed.sql; docker exec memoire-bd_devcontainer-db-1 sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d cem_db -f /tmp/seed.sql'
```

Les retirer :

```powershell
docker cp scripts/seed/04-retrait-attestations-factices.sql memoire-bd_devcontainer-db-1:/tmp/seed.sql; docker exec memoire-bd_devcontainer-db-1 sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d cem_db -f /tmp/seed.sql'
```

## PDF des attestations

Le PDF d'une vraie attestation est généré par Puppeteer : le
devcontainer installe Chrome et ses bibliothèques (`Dockerfile`, `postCreateCommand`).
