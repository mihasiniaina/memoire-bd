# Fonctionnalité « référentiels »

Modules `organizational-structure` (agences, directions, services), `location` (lieux), `provider-category`, `agent-category`, `provider` (prestataires).

## Règles métier

- **Noms uniques (D14, D15)** : la migration `20261222150000_referentiels_nom_unique` retire les espaces en trop, renomme les doublons existants et ajoute :
  - les contraintes `chk_lieu_nom` et `chk_categorie_prestataire_nom` (nom non vide) ;
  - les index uniques `lieux_nom_uniq` et `categories_prestataire_nom_uniq` sur `lower(nom)`, hors lignes rejetées.
- **Lieu encore utilisé (D21)** : la demande de suppression d'un lieu rattaché à des prestataires est refusée en 409 (voir `soft-delete`).
- **Routes des structures (E15)** : elles utilisent le paramètre `:code`. L'ancienne écriture `:code-agence` était lue par Express comme `code` suivi du texte `-agence`, ce qui rendait le renommage et le déplacement impossibles. Test HTTP : `organizational-structure.routes.spec.ts`.
- **Création (D8)** : les routes de création renvoient l'entité créée.
- **Prestataires (D17, PR2, PR4)** : l'identifiant s'appelle `prestataireID`. `GET /providers/search?nom=` fait une recherche insensible à la casse.
- **Concurrence (C3)** : `version` et `If-Match`, réponse 412 si la version est périmée.

## Limite connue

E7 : les index créés en SQL ne figurent pas dans `schema.prisma`. Un `prisma migrate dev` pourrait vouloir les supprimer.
