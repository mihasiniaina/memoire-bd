# Statistiques retenues

Statut : liste discutée le 23/12/2026. Les statistiques par prestation dépendent du module [prestations](../prestations/PLAN.md).

| N° | Question | Calcul |
|---|---|---|
| 1 | Combien de demandes, et où en sont-elles ? | total, en attente, validées, refusées |
| 2 | Quelle part est acceptée ? | validées ÷ (validées + refusées) |
| 3 | Comment évoluent les demandes ? | par mois et par statut |
| 4 | Pourquoi refuse-t-on ? | refus par motif |
| 5 | Que deviennent les attestations validées ? | utilisées dans les délais, utilisées en retard, non utilisées encore valables, non utilisées périmées |
| 6 | De combien de jours le délai est-il dépassé ? | utilisation − expiration : médiane et maximum |
| 7 | Quels prestataires sont les plus demandés ? | demandes par prestataire |
| 8 | Quelles prestations sont les plus demandées à la CEM ? | demandes par prestation |
| 9 | Et chez chaque prestataire ? | même calcul, prestataire choisi |
| 10 | Et pour chaque bénéficiaire ? | même calcul, un bénéficiaire à la fois, permission à part, pas de classement nominatif |
| A | Prestations les plus refusées | refus par prestation |
| B | Prestations utilisées en retard ou jamais utilisées | retards et périmées par prestation |
| D | Prestations par type de bénéficiaire | agent, conjoint, enfant |
| E | Prestations par ville | lieu du prestataire |
| F | Prestations par mois | date de création |

Écartés : délai de décision, montants, refus au guichet, demandes hors convention (impossibles dès la sous-étape 5 des prestations).

## Règles communes

- La période porte sur la date de création de la demande, à l'heure d'Antananarivo.
- Les attestations en cours de suppression ou supprimées ne sont pas comptées.
- Une attestation compte comme utilisée dès que sa date d'utilisation est remplie, même future.
- Un refus sans motif compte en « Non renseigné », une attestation sans prestation en « Non rattachée ».
