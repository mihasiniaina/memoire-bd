# Plan : suivi, simulation et statistiques des attestations

Statut : premier plan, remplacé étape par étape. **Étape 1 : voir [ETAPE-1.md](ETAPE-1.md)**, qui prévaut en cas de différence. Aucun code n'est écrit.
Branche des deux dépôts : `feat/suivi-attestations`, créée depuis `develop`.
Esquisses : `memoire-fd/docs/suivi-attestations/esquisses/`.

## 1. Constat

- Une attestation s'arrête à VALIDEE ou REFUSEE. Rien n'enregistre son utilisation.
- Un refus n'a ni date ni motif. Seule la validation est datée (`dt_validation`).
- Aucune durée de validité n'est définie.
- La base contient 12 attestations, presque toutes de test : trop peu pour des statistiques. Elle contient en revanche 138 bénéficiaires et 16 prestataires, qui serviront de matière au générateur.
- Le journal est en ajout seul et un trigger y copie chaque écriture sur `pec.attestations`. Des attestations factices insérées dans cette table y resteraient pour toujours.

## 2. Choix à valider

### Choix 1 : où ranger les données factices

| Option | Principe | Avantage | Inconvénient |
|---|---|---|---|
| A | Nouveaux statuts UTILISEE et EXPIREE dans `pec.attestations` | Peu de tables | Modifie le cycle de vie existant, mélange le réel et le factice, remplit le journal |
| **B (recommandée)** | Schéma PostgreSQL `simulation` séparé, réuni aux vraies attestations par une vue de lecture | Module actuel intact, suppression d'un jeu en une fois, journal propre | Une vue SQL à maintenir |
| C | Données inventées dans le navigateur | Très rapide | Rien n'est conservé, inutilisable par un chatbot |

### Choix 2 : calcul des statistiques

| Option | Principe | Avantage | Inconvénient |
|---|---|---|---|
| A | Le front charge tout et calcule | Pas d'API à écrire | Lent avec le volume, calculs à refaire pour le chatbot |
| **B (recommandée)** | Le back agrège en SQL, une fonction par statistique | Mêmes chiffres pour la page et le chatbot | Quelques routes à écrire |
| C | Outil externe (Metabase) | Beaucoup de graphiques | Autre application, autres droits d'accès |

Graphiques : Recharts, chargé seulement avec la page Statistiques. L'alternative est de les écrire en SVG, sans dépendance mais avec plus de code.

### Choix 3 : préparer le chatbot

| Option | Principe | Avantage | Inconvénient |
|---|---|---|---|
| **A (recommandée)** | Function calling : le modèle choisit parmi une liste fermée de fonctions statistiques | Chiffres identiques à la page, droits respectés, aucune donnée nominative | Répond seulement à ce que couvrent les fonctions |
| B | Le modèle écrit lui-même le SQL | Questions libres | Risque de chiffres faux et d'accès à des données de santé |
| C | Serveur MCP | Réutilisable par plusieurs assistants | Un service et une authentification de plus |

A n'empêche pas C : un serveur MCP pourrait exposer plus tard la même liste de fonctions.
Cette étape livre la liste des fonctions, leurs paramètres et leurs tests. Le chatbot lui-même et le choix du fournisseur viendront après.

## 3. Conception (avec les options recommandées)

### Données : schéma `simulation`

- `jeux_donnees` : nom, période, paramètres, graine, auteur.
- `attestations` : jeu, bénéficiaire, prestataire, nature, dates de création, de décision et de PEC, statut, motif de refus.
- `presentations` : attestation réelle **ou** factice (une seule des deux, garantie par une contrainte), date, résultat (ACCEPTEE ou REFUSEE), motif.
- Un index unique interdit deux présentations acceptées pour la même attestation.
- Vue `simulation.v_suivi_attestations` : réunit attestations réelles et factices, avec l'origine et la situation calculée.

Situation d'une attestation validée : utilisable, utilisée ou expirée. « Expirée » se déduit de la date de PEC et de la durée de validité ; elle n'est pas stockée.

### API

| Route | Rôle | Permission |
|---|---|---|
| `GET /simulation/attestations` | Attestations validées et leur situation | `simulation.lire` |
| `POST /simulation/presentations` | Contrôler puis enregistrer une utilisation ou un refus au guichet | `simulation.gerer` |
| `GET`, `POST`, `DELETE /simulation/jeux` | Lister, générer, supprimer un jeu | `simulation.lire` pour lister, `simulation.gerer` sinon |
| `GET /statistiques/{nom}` | Synthèse, évolution, parcours, répartition, motifs | `statistiques.lire` |
| `GET /statistiques/outils` | Description des fonctions pour le futur chatbot | `statistiques.lire` |

Les contrôles du guichet sont refaits par le back : statut, validité, convention du prestataire, nature de la prestation, usage unique.

### Pages

1. **Simulation**, onglet « Utiliser une attestation » : `01-simulation-utilisation.png`
2. **Simulation**, onglet « Jeux de données factices » : `02-simulation-jeux-de-donnees.png`
3. **Statistiques** : `03-statistiques.png`

Les chiffres et les noms des esquisses sont inventés. Le motif des refus décidés n'existe que dans les données factices ; pour les vraies attestations, la page affichera « Motif non renseigné ».

## 4. Étapes, validées une par une

1. Back : migration, vue, permissions.
2. Back : générateur de jeux et tests.
3. Back : présentation au guichet et tests.
4. Front : page Simulation.
5. Back : statistiques, liste de fonctions pour le chatbot et tests.
6. Front : page Statistiques.
7. Vérification de bout en bout et fiches de documentation des deux dépôts.

## 5. Questions ouvertes

| Question | Valeur retenue sans réponse |
|---|---|
| Durée de validité d'une attestation ? | 30 jours après la date de PEC |
| Une attestation sert-elle une seule fois ? | Oui |
| Faut-il des montants ? | Non : le module de facturation a été retiré du projet |
| Quelle était la seconde piste pour le chatbot (« soit par function calling soit par… ») ? | Function calling |
