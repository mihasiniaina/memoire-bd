# Synthèse des tests — 21/12/2026

| Fichier | Contenu |
|---|---|
| [01-ui-ux.md](01-ui-ux.md) | Interface, ergonomie, affichage mobile, performance côté navigateur (B1 à B17, P1 à P4) |
| [02-donnees-et-metier.md](02-donnees-et-metier.md) | Création, modification et validation des données, règles métier (D1 à D22) |
| [03-securite-permissions-temps-reel.md](03-securite-permissions-temps-reel.md) | Authentification, CSRF, permissions, comptes utilisateurs, notifications SSE |
| [05-tests-restants.md](05-tests-restants.md) | **À faire** : scénarios à deux utilisateurs (quatre yeux, notifications en direct, 403, concurrence dans l'interface) |
| [04-fichiers-familles-accessibilite-concurrence.md](04-fichiers-familles-accessibilite-concurrence.md) | Envoi de fichiers, agents et familles, prestataires, PEC dans l'interface, journal, clavier, concurrence |

## À corriger en priorité

1. **D1 / P4 — Critique** : une PEC validée peut être refusée, et une PEC refusée validée, en appelant l'API directement.
2. **D3 / B1 — Bloquant** : l'aperçu des attestations renvoie une erreur 500 dans tous les cas.
3. **D19 / D20 — Majeur** : les refus métier des demandes de suppression renvoient 500. L'utilisateur ne voit qu'une « erreur interne ».
4. **D4, D5, D11 — Majeur** : des dates impossibles ou futures sont acceptées, et une date invalide est corrigée en silence.
5. **D14 — Majeur** : des doublons sont acceptés dans les lieux et les catégories de prestataires.
6. **U2 / U3 — Majeur** : les invitations ne sont jamais envoyées (erreur 500 côté Keycloak), et la création d'un compte prend 7 s. Personne ne peut donc rejoindre l'application.
7. **C1, C2, C3 — Majeur** : aucune protection contre les actions simultanées. Des PEC en double, une validation et un refus qui passent ensemble, des modifications perdues.
8. **K1 — Majeur** : les modales ne retiennent pas le focus clavier.
9. **J1 — Majeur** : le PDF du journal d'un seul mois pèse 8,7 Mo et met 11 s à se générer.
10. **A1 à A4 — Majeur** : cohérence des agents et familles (retraité rattaché à une agence, conjoints illimités, enfant plus âgé que son parent, erreur 500 sur un matricule négatif).
11. **B2, B3 — Majeur** : les erreurs du formulaire « Nouvel agent » sont invisibles, et l'une d'elles affiche un nom de contrainte de la base.

## Couverture

Testé : toutes les pages, les filtres, le tri, la pagination, les modales, l'affichage mobile, la création, la modification et le changement d'état des PEC, les référentiels, les demandes de suppression, les rôles et les groupes, l'authentification, le CSRF, le CORS et le flux SSE.

Testé aussi : l'envoi de fichiers, les agents et familles, la mise à la retraite, les prestataires avec convention, la PEC complète dans l'interface, l'export PDF du journal, le panneau des notifications, le clavier et l'accessibilité, la concurrence et la double soumission, et le cycle de vie d'un compte utilisateur jetable.

Non testé :
- Les actions qui demandent un second compte connecté : approbation d'une demande de suppression par une seconde personne, refus 403, réception des notifications en direct. Elles sont bloquées par U2, car les invitations ne partent pas.
- L'impression réelle (boîte de dialogue du navigateur) et un audit de contraste avec un outil dédié.
