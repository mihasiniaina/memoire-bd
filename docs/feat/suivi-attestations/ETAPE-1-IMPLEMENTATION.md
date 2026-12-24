# Étape 1 : implémentation backend et frontend

Statut : **validée le 23/12/2026**. Complète [ETAPE-1.md](ETAPE-1.md).

Avancement : sous-étape 1 réalisée le 23/12/2026 ; sous-étape 2 réalisée et essayée dans l'application le 23/12/2026, validée. Ajout demandé ensuite : la liste se met à jour toutes les 15 secondes et les boutons de décision se grisent quand un collègue a déjà décidé. Sous-étape 3 réalisée et essayée sur l'API le 23/12/2026, validée. Sous-étape 4 réalisée et essayée dans l'application le 23/12/2026 (utilisations avant et après l'expiration, attestations 187 et 188), en attente de validation. Les dates d'expiration et de refus sont déjà écrites à chaque décision, pour ne pas laisser de trou avant les sous-étapes suivantes.

## 1. Comment les motifs sont uniformisés

Chaque motif a deux formes :
- le **libellé**, affiché, tel que la première personne l'a écrit ;
- la **clé**, invisible, qui sert seulement à comparer.

La clé se calcule toujours dans le même ordre :

| Règle | « ` PIÈCE  MANQUANTE. ` » devient |
|---|---|
| 1. Séparer œ et æ en deux lettres | inchangé |
| 2. Retirer les accents | ` PIECE  MANQUANTE. ` |
| 3. Mettre en minuscules | ` piece  manquante. ` |
| 4. Remplacer ponctuation et espaces répétés par un espace | ` piece manquante ` |
| 5. Retirer les espaces du début et de la fin | `piece manquante` |

Au moment du refus :
1. le backend calcule la clé du texte reçu ;
2. si la clé existe, il reprend le motif existant **et son libellé d'origine** ;
3. sinon, il crée le motif avec le texte saisi ;
4. l'attestation enregistre l'identifiant du motif, pas le texte.

La colonne de la clé est unique en base. Le tout tient dans une seule requête : `INSERT … ON CONFLICT (cle) DO UPDATE … RETURNING id`.

**Essai** (base temporaire, supprimée ensuite) : deux refus simultanés avec « Pièce manquante » et « PIECE MANQUANTE » donnent un seul motif, « Pièce manquante ».

**Ce qui n'est pas uniformisé** : pluriels, fautes de frappe et synonymes. « Pièces manquantes » reste un autre motif. Les fusionner automatiquement risquerait de réunir deux motifs différents. C'est l'autocomplétion qui réduit ces cas, avant l'enregistrement.

| Protection | Où | Rôle |
|---|---|---|
| Suggestions | Frontend | Aide à choisir un motif existant |
| Clé | Backend | Reconnaît la même saisie écrite autrement |
| Unicité | Base | Empêche tout doublon, même simultané |

## 2. Parcours complet d'un refus

1. L'utilisateur clique sur « Rejeter ». La fenêtre s'ouvre et charge `GET /attestations/motifs-refus`.
2. Il tape ; le navigateur filtre la liste, sans nouvel appel à chaque lettre.
3. Il confirme : `PATCH /attestations/{id}/rejection` avec `{ motif, explication }`.
4. Dans **une seule transaction**, le backend vérifie que l'attestation est en attente, trouve ou crée le motif, enregistre le refus et prévient le demandeur.
5. Si une opération échoue, tout est annulé, y compris le motif créé.
6. Une fois le refus enregistré, le PDF est supprimé. Si le fichier ne peut pas l'être, le refus reste valable et le backend écrit un avertissement.
7. La ligne du tableau se met à jour avec le motif retenu.

## 3. Backend

Tout reste dans le module `attestation` : un motif n'existe que pour un refus.

| Fichier | Action | Contenu |
|---|---|---|
| `prisma/models/pris_en_charge/attestation.prisma` | modifier | cinq colonnes et modèle `MotifRefus` |
| `prisma/migrations/…_suivi_attestations` | créer | table, colonnes, contraintes, reprise des données |
| `src/common/settings/env.validator.ts` | modifier | `PEC_VALIDITE_JOURS` (30 par défaut) |
| `attestation/domain/cle-motif.ts` | créer | calcul de la clé, sans dépendance |
| `attestation/domain/etat-attestation.ts` | modifier | `verifierUtilisable()`, permis seulement si validée |
| `attestation/dtos/reject-attestation.dto.ts` | créer | `motif` obligatoire (100 caractères), `explication` facultative (500) |
| `attestation/dtos/use-attestation.dto.ts` | créer | `dateUtilisation` |
| `attestation/repositories/motif-refus.repository.ts` | créer | trouver ou créer, lister avec le nombre d'utilisations |
| `attestation/repositories/attestation.repository.ts` | modifier | dates, motif, utilisation atomique |
| `attestation/use-cases/attestation.review.ts` | modifier | expiration à la validation, motif au refus |
| `attestation/use-cases/attestation.use.ts` | créer | utilisation simulée |
| `attestation/attestation.controller.ts` | modifier | trois routes (tableau suivant) |
| `securite/permissions/` | modifier | `attestations.simuler` |
| `journal/presentation/journal-libelles.ts` | modifier | libellé du motif au lieu de son numéro |

| Route | Permission | Erreurs |
|---|---|---|
| `GET /attestations/motifs-refus` | `attestations.rejeter` | |
| `PATCH /attestations/{id}/rejection` | `attestations.rejeter` | 400 motif vide ou sans lettre ni chiffre ; 409 déjà décidée |
| `PATCH /attestations/{id}/utilisation` | `attestations.simuler` | 400 date avant la validation ; 409 non validée ou déjà utilisée |

- Le nombre d'utilisations d'un motif est compté dans les attestations, pas stocké. Il ne peut donc pas devenir faux.
- L'utilisation se fait par un `UPDATE` conditionné par « validée et date d'utilisation vide » : deux utilisations simultanées ne peuvent pas réussir.

## 4. Frontend

| Fichier | Action | Contenu |
|---|---|---|
| `shared/infrastructure/api` | régénérer | types tirés du Swagger (`npm run api:types`) |
| `features/pec/domain` | modifier | dates, motif, type `MotifRefus`, contrat du dépôt |
| `features/pec/application/pecUseCases.ts` | modifier | `rejectAttestation(id, refus)`, `listMotifsRefus()`, `recordUtilisation(id, date)` (un nom en `use…` serait pris pour un hook React) |
| `features/pec/infrastructure` | modifier | appels aux routes |
| `shared/presentation/ui/AutocompleteField.tsx` | créer | champ libre avec suggestions, réutilisable, au clavier aussi |
| `features/pec/presentation/components/RejectAttestationDialog.tsx` | créer | observations, motif, explication |
| `features/pec/presentation/pages/PriseEnChargePage.tsx` | modifier | nouvelle fenêtre de refus, puis colonnes de dates et de motif |
| `features/pec/presentation/pages/SimulationPage.tsx` | créer | page Simulation : liste, confirmation, enregistrement |
| `features/pec/presentation/components/UtilisationPanel.tsx` | créer | attestation choisie et date d'utilisation |
| `features/pec/presentation/utils/utilisation.ts` | créer | jour à Antananarivo, contrôle de la date |
| `app/pages.config.tsx`, `app/routes.constants.ts`, `app/layout/Sidebar.tsx` | modifier | page et section de menu « Suivi » |

- Le champ réutilise `textMatches` (`columnFilters.ts`), qui ignore déjà accents et majuscules.
- La fenêtre de confirmation actuelle se ferme même en cas d'erreur. Une fenêtre dédiée est nécessaire pour ne pas perdre le texte saisi.
- Le frontend ne calcule jamais la clé : la règle n'existe qu'à un endroit, le backend.
- Si les suggestions ne se chargent pas, la saisie libre reste possible.
- La page Simulation ne montre rien de l'expiration. Les calculs de retard seront écrits à l'étape des statistiques.

## 5. Ordre de réalisation

Chaque sous-étape est testée, puis attend votre validation.

| N° | Contenu | Terminé quand |
|---|---|---|
| 1 | Migration et reprise | les 12 attestations sont intactes, dates reprises |
| 2 | Refus motivé, back et front | un même motif écrit de trois façons donne une seule suggestion |
| 3 | Utilisation, backend | tests des règles et de deux utilisations simultanées |
| 4 | Page Simulation | utilisation avant et après expiration, vues dans l'application |
| 5 | Colonnes de Prises en charge, documentation | parcours complet vérifié dans l'application |

La sous-étape 2 modifie l'API et le front ensemble : l'ancien front ne pourrait plus refuser une attestation avec la nouvelle API. Les deux branches devront être fusionnées en même temps.

## 6. PDF d'une attestation refusée

La fenêtre de rejet annonçait la suppression du PDF sans que le code la fasse (E22 dans `docs/erreurs-decouvertes.md`). Il est réellement supprimé depuis la sous-étape 2. Les PDF des attestations refusées avant cette date restent sur le disque.
