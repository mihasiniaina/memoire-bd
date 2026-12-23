# Fonctionnalité « attestation » (prises en charge)

Module `src/modules/attestation`. Il gère les attestations de prise en charge (PEC) : création, modification, validation, refus, aperçu PNG et PDF.

## Cycle de vie : patron État (D1, P4)

`domain/etat-attestation.ts` définit `EtatAttestation` et trois états : `EtatEnAttente`, `EtatValidee`, `EtatRefusee`. Seul l'état en attente accepte la modification, la validation et le refus. Les autres lèvent une erreur métier (409). Une PEC validée ne peut donc plus être refusée par un appel direct à l'API, et inversement.

## Actions simultanées (C1, C2, C3)

- Les transitions utilisent un `updateMany` conditionné par le statut : si deux personnes valident et refusent en même temps, une seule réussit.
- L'index unique `attestations_doublon_uniq` empêche de créer deux fois la même PEC.
- La modification exige la `version` dans l'en-tête `If-Match`. Une version périmée renvoie 412.

## Refus motivé

- `PATCH /attestations/{id}/rejection` exige un `motif` en saisie libre (100 caractères) et accepte une `explication` (500).
- `common/utils/cle-texte.ts` ignore accents, majuscules et ponctuation : un motif déjà connu garde sa première formulation. `GET /attestations/motifs-refus` les liste, les plus utilisés d'abord.
- Le motif, le refus et la notification sont dans la même transaction. Le PDF est supprimé ensuite.
- La validation fixe `dateExpiration` (`PEC_VALIDITE_JOURS`). Il n'y a pas de statut « expirée ».

## Utilisation simulée

- `PATCH /attestations/{id}/utilisation` enregistre `dateUtilisation`, une seule fois et seulement pour une attestation validée. Permission `attestations.simuler`.
- La date peut être future ou postérieure à l'expiration, mais pas antérieure au jour de la validation (heure d'Antananarivo).
- Il n'y a pas de statut « utilisée » : date vide = non utilisée. Le retard se calcule avec `dateExpiration`.
- L'écriture est conditionnée par « validée et non utilisée » : deux utilisations simultanées ne peuvent pas réussir.
- Aucune notification, aucune annulation. L'action est tracée dans le journal.

## Données

- Les dates impossibles ou futures sont refusées, et une date invalide n'est plus corrigée en silence (D4, D5, D11).
- `POST /attestations` renvoie l'attestation créée (D6).
- `UpdatePartialAttestationDto` : tous les champs sont facultatifs (D9). Le changement de bénéficiaire est réellement enregistré (E16).
- Les listes (`findAll`, `findByBeneficiaryIdp`) ajoutent un champ `libelles` (prestataire, lieu, agent, affectation), chargé en deux requêtes groupées (`avecLibelles`). Le front n'a plus besoin des référentiels pour afficher le tableau (D10, P4).
- Le chemin interne du fichier (`attestationPath`) n'est plus exposé. Toutes les réponses passent par `versAttestationResponse()`.

## PDF et aperçu (D3, D7)

- `services/attesatation-pdf.service.ts` rend `templates/attestation.hbs` avec Puppeteer.
- Le style vient de `templates/assets/attestation.css`, compilé une fois par `npm run build:attestation-css` (Tailwind v4 installé dans un dossier temporaire). Il n'y a plus de CDN : un PDF prend environ 300 ms au lieu de 900 ms.
- À relancer après toute modification des classes du modèle.

## Tests

`etat-attestation.spec.ts`, `attestation.repository.spec.ts` (dont les libellés), `cle-texte.spec.ts`, `validite.spec.ts`, `attestation.review.spec.ts` et `attestation.use.spec.ts` (décisions et utilisation sur le schéma réel).

## Limites connues

- E19 : les modèles disparaissent parfois du `dist` du conteneur.
- E20 : le logo pèse 443 Ko, si bien qu'un PDF fait environ 475 Ko.
