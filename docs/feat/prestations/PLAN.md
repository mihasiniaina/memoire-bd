# Plan : les prestations, table métier

Statut : **validé le 23/12/2026**. Sous-étape 1 réalisée. Sous-étape 2 réalisée. Sous-étape 3 réalisée. Sous-étape 4 réalisée et essayée à l'écran le 23/12/2026. Sous-étape 5 codée, testée et essayée à l'écran le 24/12/2026. Sous-étape 6 réalisée le 24/12/2026. Sous-étapes 7 et 8 réalisées et essayées à l'écran le 24/12/2026, voir `../suivi-attestations/STATISTIQUES.md`. Chaque sous-étape est détaillée, validée, puis réalisée.

## Pourquoi

Les prestations sont aujourd'hui du texte libre : `liste_prestation` chez le prestataire, `nature_prestation` dans l'attestation. On ne peut pas les compter de façon fiable. Les statistiques par prestation (voir [STATISTIQUES.md](../suivi-attestations/STATISTIQUES.md)) demandent une liste unique.

## Règles métier

1. La CEM gère une liste unique de prestations. Deux prestations ne peuvent pas avoir le même nom, majuscules, accents et ponctuation ignorés.
2. Un prestataire couvre une ou plusieurs prestations.
3. Une attestation porte sur une seule prestation, choisie parmi celles du prestataire.
4. Retirer une prestation à un prestataire ne change pas ses anciennes attestations.
5. Une prestation encore couverte par un prestataire ne peut pas être supprimée. Les anciennes attestations ne bloquent pas : elles gardent leur texte et leur lien.
6. Renommer une prestation ne modifie pas les PDF déjà émis : `nature_prestation` garde le nom au jour de la demande.

## Sous-étapes

| N° | Contenu | Terminé quand |
|---|---|---|
| 1 | Base : tables et reprise des données | 7 prestations, 31 liens, attestations intactes |
| 2 | Backend : module `prestation`, permissions, suppression, journal, notifications | règles testées, dont deux créations simultanées |
| 3 | Frontend : onglet « Prestations » des référentiels | créer, renommer, demander la suppression à l'écran |
| 4 | Prestataires, backend et frontend | cases à cocher au lieu du texte ; `liste_prestation` retirée |
| 5 | Attestations, backend et frontend | choix limité aux prestations du prestataire |
| 6 | Données factices sur plusieurs mois | ajout et retrait sans toucher aux vraies attestations ni au journal |
| 7 | Statistiques | |
| 8 | Esquisse, puis page Statistiques | |

L'API change aux sous-étapes 4 et 5 : backend et frontend doivent être mis en ligne ensemble.

## Sous-étape 1 : base de données

| Objet | Contenu |
|---|---|
| `pec.prestations` | `id`, `nom` (100), `cle` (comparaison), colonnes habituelles de suppression et d'audit |
| `pec.prestataire_prestations` | `prestataire_id` + `prestation_id`, clé primaire sur les deux |
| `pec.attestations.prestation_id` | facultatif, vers `pec.prestations` |

- **Unicité** : index unique sur `cle`, hors lignes supprimées, pour pouvoir recréer un nom supprimé.
- **Clé** : même calcul que les motifs de refus (`cleTexte`, dans `common/utils`).
- **Reprise** : `liste_prestation` découpée sur la virgule, le point-virgule et le retour à la ligne.
- **Attestations** : rattachées si leur texte a la même clé qu'une prestation, sinon `prestation_id` reste vide (« Non rattachée »).
- **Journal** : trigger posé sur les deux tables, suspendu pendant la reprise.
- `liste_prestation` reste en place jusqu'à la sous-étape 4 : l'application actuelle continue de fonctionner. La migration de la sous-étape 4 refait la reprise avant de retirer la colonne, pour ne pas perdre les modifications faites entre-temps.

**Résultat du 23/12/2026** : 7 prestations et 31 liens pour les 16 prestataires ; attestations, prestataires et journal inchangés. Aucune des 27 attestations ne correspond à une prestation : elles sont toutes « Non rattachée ».

Fichiers : migration `20261224090000_prestations`, `prestataire.prisma`, `attestation.prisma`, `utilisateur.prisma` (relations d'audit).

## Sous-étape 2 : backend

| Action | Route | Permission |
|---|---|---|
| Lister, avec `nombrePrestataires` | `GET /prestations` | tout utilisateur connecté |
| Créer | `POST /prestations` | `prestations.creer` |
| Renommer (`If-Match`) | `PATCH /prestations/:id` | `prestations.modifier` |
| Supprimer | demandes de suppression, ressource `prestation` | `prestations.supprimer` et `suppression.creer` |

| Cas | Réponse |
|---|---|
| Nom déjà pris, accents, majuscules et ponctuation ignorés | 409, avec le nom existant |
| Nom vide, sans lettre ni chiffre, ou de plus de 100 caractères | 400 |
| Fiche modifiée entre-temps | 412 |
| Suppression alors qu'un prestataire la couvre | refusée, avec la liste des prestataires |

Fichiers : module `src/modules/prestation/`, migration `20261224100000_permissions_prestations`, tests `prestation.repository.spec.ts`.

À prévoir aux sous-étapes 4 et 5 : refuser de rattacher un prestataire ou une attestation à une prestation supprimée ou en attente de suppression.

## Sous-étape 3 : onglet « Prestations » des référentiels

- Esquisses : `memoire-fd/docs/prestations/esquisses/`.
- Liste avec le nombre de prestataires, sans identifiant ; création, renommage et demande de suppression comme les autres onglets.
- Un refus de l'API s'affiche dans le formulaire, pour tous les onglets.
- Un clic sur une notification de prestation ouvre l'onglet sur la bonne ligne.

## Sous-étape 4 : prestations dans la fiche d'un prestataire

- Esquisses : `memoire-fd/docs/prestations/esquisses/prestataire/`.
- La fiche envoie `prestationIDs` (la liste complète) et `nouvellesPrestations` (noms à créer). Au moins une prestation est obligatoire.
- Les nouvelles prestations sont créées dans la même transaction que le prestataire : si la fiche est refusée, rien n'est créé.
- Ajouter un nom demande le droit `prestations.creer`. Un nom déjà connu, même ajouté entre-temps, désigne la prestation existante.
- Une prestation en attente de suppression ne peut pas être choisie.
- Modifier les prestations fait avancer la version de la fiche. Seules les différences sont écrites et journalisées.
- Migration `20261224110000_retrait_liste_prestation` : reprise des fiches créées ou modifiées depuis la première, puis retrait de la colonne.
- `GET /providers` renvoie `prestations` (`id`, `nom`) à la place de `listePrestation`.
- Dans les référentiels, le nombre de prestataires ouvre `/prestataires?prestation=<nom>`, liste filtrée.

## Sous-étape 5 : prestation d'une attestation

- Esquisses : `memoire-fd/docs/prestations/esquisses/attestation/`.
- La fiche envoie `prestationID` à la place de `naturePrestation`. L'API recopie le nom de la prestation dans `nature_prestation`, repris sur le PDF. Aucune migration.
- La prestation doit être couverte par le prestataire, sinon 400. Une prestation supprimée ou en attente de suppression n'est jamais proposée ni acceptée.
- À la modification, rien n'est revérifié tant que le prestataire et la prestation restent les mêmes : l'attestation garde une prestation retirée ou renommée depuis, ou son ancien texte libre.
- Changer de prestataire demande une prestation qu'il couvre.
- Un doublon se reconnaît au lien ou au nom de la prestation, au cas où elle aurait été renommée.
- Le journal n'affiche que le nom (« Prestation »), pas le lien.
- Règles dans `attestation/domain/prestation-attestation.ts`, tests dans `attestation.prestation.spec.ts`.

## Sous-étape 6 : données factices

- 600 attestations dans `pec.attestations`, numéros réservés à partir de 900001. Remplace l'idée d'un schéma `simulation` séparé : les statistiques lisent une seule source.
- Ajout, relance et retrait : `scripts/seed/03-attestations-factices.sql` et `04-retrait-attestations-factices.sql` (voir `scripts/seed/README.md`). À lancer à la main, jamais en production.
- Le contenu suit les règles de l'application : prestation couverte, validité de 30 jours, pas de doublon, aucune date future.
- Les dates partent du jour du lancement : relancer un autre jour change les totaux.

**Totaux attendus le 24/12/2026**, vraies attestations comprises, hors suppressions en cours (607), pour contrôler la sous-étape 7 :

| Mesure | Valeur |
|---|---|
| Validées, refusées, en attente | 459, 94, 54 |
| Utilisées à temps, utilisées en retard | 261, 54 |
| Non utilisées encore valables, non utilisées périmées | 16, 128 |
| Retard : médiane, maximum | 16 jours, 25 jours |
| Consultation, Médicaments, Analyses biologiques, Hospitalisation | 208, 89, 81, 68 |
| Radiologie, Soins dentaires, Chirurgie, Non rattachée | 58, 49, 26, 28 |
| Refus : Pièce manquante, Délai dépassé, Non renseigné | 45, 29, 20 |
| Agents, conjoints, enfants | 207, 94, 306 |
