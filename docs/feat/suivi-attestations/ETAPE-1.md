# Étape 1 : simulation de l'utilisation des attestations

Statut : **validée le 23/12/2026** (version 3). Sous-étape 1 réalisée, voir le plan d'implémentation.
Esquisses : `memoire-fd/docs/suivi-attestations/esquisses/etape-1/`.
Implémentation : [ETAPE-1-IMPLEMENTATION.md](ETAPE-1-IMPLEMENTATION.md).

## 1. Décisions prises

- **Un seul refus**, celui de la demande, décidé par l'utilisateur de la CEM. Il doit être motivé.
- Une attestation validée est **toujours utilisable**, même après sa date d'expiration.
- **La page Simulation ne dit pas si une attestation est périmée** (décision du 23/12/2026) : ni date d'expiration, ni alerte, ni retard. Le dépassement ne se voit que dans les statistiques.
- **Pas de statut « expirée »** et pas de tâche planifiée. La validité se calcule avec la date de validation et la date d'expiration.

## 2. Règles

Les statuts restent ceux d'aujourd'hui : en attente, validée, refusée. Le reste vient de trois dates.

| Date | Remplie quand |
|---|---|
| Validation (existe déjà) | l'utilisateur valide la demande |
| Expiration (nouvelle) | en même temps : validation + 30 jours |
| Utilisation (nouvelle) | on simule l'utilisation ; vide = non utilisée |

| Question | Calcul |
|---|---|
| Est-elle utilisée ? | la date d'utilisation est remplie |
| A-t-elle été utilisée dans les délais ? | utilisation ≤ expiration |
| De combien de jours le délai est-il dépassé ? | utilisation − expiration |
| Délai dépassé sans utilisation ? | aujourd'hui > expiration, et utilisation vide |

- Une attestation ne s'utilise qu'une fois, et seulement si elle est validée.
- La date d'utilisation simulée est libre à partir de la date de validation, y compris dans le futur, pour pouvoir simuler un dépassement.
- La date d'expiration est conservée : changer la durée plus tard ne modifie pas les anciennes attestations.
- Le refus demande un motif, en saisie libre avec suggestions. L'explication est facultative.

### Motif de refus : saisie libre avec suggestions

- L'utilisateur écrit ce qu'il veut. Dès les premières lettres, les motifs déjà utilisés s'affichent, les plus fréquents d'abord.
- Un motif est proposé **dès sa première utilisation**. Attendre qu'il revienne plusieurs fois laisserait le temps à d'autres formulations de s'installer.
- Les différences de majuscules, d'accents, d'espaces et de ponctuation sont ignorées : la première formulation est conservée.
- Un motif vraiment nouveau est ajouté à la liste au moment du refus.

Essai sur 7 saisies : « Pièce manquante », « piece manquante » et « PIÈCE  MANQUANTE. » donnent un seul motif. **Limite** : « Pièces manquantes » et « Il manque des pièces » restent des motifs distincts, car le système ne fusionne pas le sens. Les suggestions réduisent ce risque : taper « piec » ou « manq » affiche les trois.

**Vérification** : le calcul, lancé en lecture seule sur les 4 attestations validées de la base, donne le bon résultat. Exemple : l'attestation 162, validée le 21/12/2026, expire le 20/01/2027. Utilisée le 10/01, elle est dans les délais ; le 01/02, elle a 12 jours de retard.

## 3. Modifications

**Base** : cinq colonnes dans `pec.attestations` et une petite table de motifs.
- `dt_expiration`, `dt_utilisation`, `motif_refus_id`, `explication_refus` et `dt_refus` (pour dater les refus dans les statistiques).
- `pec.motifs_refus` : libellé et clé simplifiée unique (sans accents ni majuscules). La base garantit ainsi une seule formulation, même si deux personnes saisissent le même motif en même temps.
- Reprise : expiration calculée pour les 4 attestations validées ; date de refus retrouvée dans le journal pour les 5 refusées, dont le motif reste « Non renseigné ».

**API**
- `PATCH /attestations/{id}/rejection` exige `motif` (texte) et accepte `explication`. Le front change en même temps.
- `GET /attestations/motifs-refus` renvoie les motifs et leur nombre d'utilisations.
- `PATCH /attestations/{id}/utilisation` enregistre la date d'utilisation simulée.
- Les réponses ajoutent les dates, le motif et l'explication.
- Permission `attestations.simuler`, donnée au rôle ADMIN.
- Le patron État existant porte la règle : seule une attestation validée et non utilisée peut être utilisée. Deux utilisations simultanées ne peuvent pas réussir toutes les deux.

## 4. Esquisses

1. `01-prises-en-charge-statuts.png` : la liste avec les dates, l'utilisation et le motif.
2. `02-refus-motif.png` : le refus, avec un motif déjà connu puis un motif nouveau.
3. `03-simulation-utilisation.png` : première version de la page Simulation, **remplacée** par les trois suivantes.
4. `04-simulation-choix.png`, `05-simulation-confirmation.png`, `06-simulation-deja-utilisee.png` : page Simulation, validée le 23/12/2026.

## 5. Sous-étapes, validées une par une

1. Back : migration et reprise des données.
2. Back et front : motif du refus.
3. Back : utilisation simulée et tests.
4. Front : page Simulation.
5. Front : dates et utilisation dans Prises en charge (à redécider : l'expiration et l'utilisation côte à côte y révéleraient le dépassement), puis vérification dans l'application et documentation.

L'étape 2 ne commence qu'après votre validation de l'étape 1 terminée.
