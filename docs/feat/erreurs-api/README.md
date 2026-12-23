# Fonctionnalité « erreurs de l'API »

Fichiers `src/common/errors/*` et `src/common/filters/*`.

## Principe

Toute erreur renvoyée au front est en français et ne montre aucun détail technique (nom de contrainte, de table ou de modèle).

## Pièces

- **`database.errors.ts`** : erreurs Prisma ou PostgreSQL traduites en erreurs métier. `ForeignKeyError.cas` distingue une référence inconnue (`reference`, 422) d'une ligne encore utilisée (`utilise`, 409).
- **`entity-labels.ts`** : libellés français des entités et des clés étrangères.
- **`messages-fr.ts`** :
  - `traduireMessage` et `traduireCorps` traduisent les messages de class-validator, des pipes Nest et de Multer ;
  - les doublons sont supprimés.
- **Filtre global** :
  - une violation de contrainte CHECK renvoie 400 ;
  - une référence inconnue renvoie 422 ;
  - le corps de chaque `HttpException` passe par `traduireCorps`.
- **`suppression.errors.ts`** : `EncoreUtiliseError` (409).
- **Envoi d'images** : `image-file.pipe.ts` utilise `messageImageRefusee` ; le format refusé est la constante `FORMAT_IMAGE_REFUSE`.

## Diagnostic

Le middleware `src/common/middlewares/requetes-lentes.middleware.ts` journalise les requêtes plus lentes que `REQUETE_LENTE_MS` (500 ms par défaut), avec la route déclarée (D12, PR3).

## Limites connues

- E9 : marques de genre et noms techniques de champs dans certains messages.
- E10 : nom du modèle dans les messages de suppression logique.
