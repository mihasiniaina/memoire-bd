# Fonctionnalité « agents et familles »

Modules `agent`, `agent-family`, `beneficiary`, `agent-category`.

## Règles métier

- **Retraite (A1, A6)** : un agent retraité n'a plus d'affectation. `retireAgent` passe par un `updateMany` conditionnel. Une seconde mise à la retraite renvoie 409 « L'agent X est déjà à la retraite. »
- **Enfants (A3)** : un enfant ne peut pas être né avant son parent agent.
- **Conjoints (A2)** : pas de limite. C'est un choix métier.
- **Matricule (A4)** : un matricule négatif est refusé en 400, et non plus en 500.
- **Références absentes (A5)** : une clé étrangère inconnue renvoie 422 avec un message en français.

## Concurrence (C3)

Les modifications d'agent, de conjoint, d'enfant et de bénéficiaire exigent la `version` dans `If-Match`. Une version périmée renvoie 412.

## Recherche

`GET /agents/search`, `/search/first-name`, `/search/last-name` : recherche par nom ou prénom.

## Limites connues

P2 : `GET /agents` renvoie toute la liste, sans pagination côté serveur.
