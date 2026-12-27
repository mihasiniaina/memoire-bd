# Page Statistiques

Statut : contenu et esquisses (`memoire-fd/docs/statistiques/esquisses/`) validés, page codée, testée et essayée à l'écran (ordinateur et téléphone) le 24/12/2026. Remplace la liste du 23/12/2026.

## Questions auxquelles la page répond

| Onglet | Question | Contenu |
|---|---|---|
| Vue générale | Quelles prestations sont les plus demandées ? Pourquoi refuse-t-on ? | totaux, demandes et personnes par mois, prestations, motifs de refus, usage des attestations validées |
| Prestataires | Lesquels garder ? Lequel est le plus utilisé pour telle prestation ? | utilisées, demandées, personnes, refusées, avis et raison ; filtre par prestation |
| Bénéficiaires | Qui a fait quoi, et chez qui ? | récapitulatif par personne, sans classement ; détail par prestation et prestataire |

## Avis sur un prestataire

| Avis | Condition |
|---|---|
| Trop récent | convention commencée depuis moins de 3 mois |
| À garder | seul de sa ville pour au moins une prestation |
| À examiner | remplaçable, et aucune utilisation ou moins de la moitié de la médiane des utilisations |
| Utile | les autres |

La première condition remplie l'emporte. Les prestataires trop récents ne comptent pas dans la médiane. La raison est toujours affichée et la décision reste humaine. L'avis porte sur toutes les prestations du prestataire, même si la liste est filtrée.

## Règles communes

- Période de mois à mois, par défaut les 12 derniers mois, mois en cours compris.
- Une demande compte dans son mois de création, à l'heure d'Antananarivo. « Utilisée » : demandée dans la période, puis utilisée.
- Les attestations supprimées ou en attente de suppression ne sont pas comptées.
- Une prestation supprimée ou en attente de suppression n'est jamais nommée. Ses attestations restent comptées, dans « Non rattachée ». Si la demande de suppression est rejetée ou annulée, la prestation réapparaît avec ses chiffres.
- Une attestation compte comme utilisée dès que sa date d'utilisation est remplie, même future.
- Une personne compte une fois par mois. Les mois ne s'additionnent donc pas.
- Part acceptée = validées ÷ (validées + refusées), vide sans décision.
- Le dernier jour de validité compte comme valable.
- Un mois sans demande apparaît avec 0.
- Un refus sans motif compte en « Non renseigné », une attestation sans prestation en « Non rattachée ».

## API

| Adresse | Droit |
|---|---|
| `GET /statistiques/attestations?du&au` | `statistiques.lire` |
| `GET /statistiques/beneficiaires?du&au` | `statistiques.beneficiaires` |
| `GET /statistiques/beneficiaires/:idp?du&au` | `statistiques.beneficiaires` |

Période : `AAAA-MM`, 12 mois au plus, comme pour le journal. La migration `20261224120000_permissions_statistiques` crée les deux droits et les donne au rôle ADMIN.

Durée mesurée le 24/12/2026 : 17 ms pour 597 demandes, 0,7 s pour 50 000.

## Code

- Backend : `src/modules/statistiques/`. Une réponse = une requête SQL, donc des chiffres pris au même instant. L'avis est dans `domain/avis-prestataire.ts`.
- Frontend : `src/features/statistics/`. Graphiques sans bibliothèque. La vue affichée est gardée dans l'historique du navigateur, sans identifiant de personne dans l'adresse.

## Écartés

Prestations par ville, par mois et par type de bénéficiaire, délai de décision, montants, refus au guichet, demandes hors convention.
