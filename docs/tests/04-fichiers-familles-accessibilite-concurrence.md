# 04 — Fichiers, familles, prestataires, journal, accessibilité et concurrence (21/12/2026)

Session : Administrateur. Données de test marquées `QATEST` / `QA5933`.

## Envoi de fichiers

| # | Statut | Constat |
|---|---|---|
| F1 | OK | Le serveur vérifie le contenu réel des fichiers, pas seulement leur extension. Un faux PNG (contenu PDF), un SVG (risque XSS) ou un `.txt` → 400. Un faux PDF → 400 « not a valid PDF ». |
| F2 | OK | Taille maximale respectée : image de 3 Mo → 413, PDF de 11 Mo → 413. Image ou convention absente → 400. |
| F3 | Mineur | Les messages d'erreur sont techniques et en anglais. Ils exposent l'expression régulière interne : *« Validation failed (current file type is image/png, expected type is /^(image\/jpeg\|image\/png\|image\/webp)$/) »*. Pour un faux PNG, le message parle même de « image/png » alors que c'est le contenu qui est refusé. Le formulaire doit afficher « Format non accepté : JPEG, PNG ou WEBP ». |
| F4 | Mineur | Les PDF (attestation, journal) sont servis sans en-tête `Content-Disposition`. Le nom de fichier proposé au téléchargement dépend donc du navigateur. |

## Agents et familles

| # | Gravité | Constat |
|---|---|---|
| A1 | Majeur | Un agent peut être **créé directement à l'état « RETRAITE »** tout en étant rattaché à une agence (`structureID=A-TSA`). La contrainte `chk_agent_affectation` ne couvre pas ce cas. On trouve aussi dans le seed RAKOTO Fano en RETRAITE avec une fonction « Comptable ». |
| A2 | Majeur | **Nombre de conjoints illimité** (3 créés pour l'agent 100090) et sexe non contrôlé. À valider avec le métier : au moins une alerte, ou une limite à un seul conjoint actif. |
| A3 | Majeur | Un enfant **plus âgé que l'agent** (né en 1950, agent né en 1990) ou **né dans le futur** (2030) est accepté. |
| A4 | Majeur | Matricule négatif (`-5`) → **500** au lieu d'une erreur 400. |
| A5 | Moyen | Agence inconnue, ou agent inconnu pour un enfant → 409 « Invalid reference or record still in use (Agent) ». Le message est générique, en anglais, et le code ne convient pas : c'est une référence introuvable (404 ou 422). |
| A6 | Moyen | Mettre à la retraite deux fois → 204 les deux fois, sans signaler que l'agent était déjà retraité. La retraite efface bien l'agence et la fonction. |
| A7 | Moyen | Une PEC est acceptée pour l'enfant d'un agent **retraité**. À vérifier avec le métier : les ayants droit d'un retraité restent-ils couverts ? |
| A8 | Mineur | Noms de champs incohérents : `carteSocialPath` (famille) contre `carteSocialePath` (bénéficiaire). |
| A9 | OK | Créer un agent crée automatiquement son bénéficiaire (`100090AGT01`). Les identifiants IDP des conjoints (`CJT01..03`) et des enfants (`EFT01..03`) sont générés correctement. Un matricule en double → 409. Remplacer la carte professionnelle fonctionne. |

## Prestataires

| # | Statut | Constat |
|---|---|---|
| PR1 | OK | Création complète avec la convention PDF (201, avec le corps de la réponse). Un NIF ou STAT en double → 409. Une date de fin avant la date de début → refusée. La convention se remplace et se relit sans problème. |
| PR2 | Mineur | « Date de fin avant début » renvoie **409** au lieu de 400, avec un message en anglais. |
| PR3 | Mineur | Création lente (environ 1 s, enregistrement du PDF compris). |
| PR4 | Info | `GET /providers/search` ne filtre que par lieu et catégorie, pas par nom. Le paramètre `nom` est ignoré en silence. |

## Prise en charge saisie dans l'interface

| # | Statut | Constat |
|---|---|---|
| UI1 | OK | Parcours complet sans erreur : Bénéficiaires → Attestations → Nouvelle attestation → confirmation → toast « Attestation créée » → PEC 2026-168 → page PEC → Valider → confirmation → toast « Attestation validée ». Le PDF se télécharge (471 Ko). |
| UI2 | OK | **Double-clic** sur « Créer » : une seule PEC est créée. Le second envoi est annulé (`ERR_ABORTED`). |
| UI3 | Moyen | Un double-clic sur « Créer l'attestation » ouvre la confirmation, puis le second clic, qui tombe sur le fond, la **referme aussitôt**. L'utilisateur croit que rien ne s'est passé. |
| UI4 | Moyen | La liste des localités du formulaire PEC contient les entrées invalides du référentiel : une option **vide** (lieu 16, uniquement des espaces) et un nom de 5 000 caractères qui casse la liste déroulante. C'est la conséquence de D15 et D16. |
| UI5 | Mineur | Une PEC datée du **01/01/2099** apparaît dans « À traiter » sans aucune alerte visuelle. |
| UI6 | OK | La page « Attestations du bénéficiaire » garde son contexte après un rechargement. |

## Journal et notifications

| # | Gravité | Constat |
|---|---|---|
| J1 | **Majeur** | L'export PDF du journal d'**un mois** pèse **8,7 Mo** et met **11,5 s** à se générer (14,5 s sur 3 mois) pour 364 actions. Le volume réel le fera exploser (risque de délai dépassé). Pistes : génération en tâche de fond, pagination, PDF sans images ni polices lourdes. |
| J2 | OK | Pendant la génération, le bouton passe à « Préparation… » et se désactive. |
| J3 | Moyen | Le paramètre `recherche` de `/journal` est ignoré (même total, 364). La recherche ne porte que sur la page affichée (déjà noté en B9). |
| J4 | OK | Période inversée → 400 en français, mois invalide → 400, taille limitée à 200, page hors limite → liste vide. |
| N1 | OK | Le panneau des notifications s'ouvre, les filtres « Toutes / Non lues » fonctionnent, l'état vide s'affiche. Échap ferme le panneau et rend le focus à la cloche. Notification inconnue → 404. |
| N2 | Info | L'administrateur n'a **aucune** notification après toutes ces actions : il en est l'auteur, donc il est exclu. Pour la réception en direct, voir le rapport 03. |

## Accessibilité et clavier

| # | Gravité | Constat |
|---|---|---|
| K1 | **Majeur** | **Le focus n'entre pas dans les modales** (« Nouvel agent ») : il reste sur le bouton d'ouverture. Ensuite, **Tab et Maj+Tab sortent de la modale** et parcourent la page en arrière-plan (menu, profil, « Modifier »…). Sans souris, ces fenêtres sont presque inutilisables. |
| K2 | Moyen | Pas de lien d'évitement (« Aller au contenu ») : le premier Tab arrive dans le menu latéral. |
| K3 | Moyen | Le titre de l'onglet reste « frais-medicaux-cem-frontend » sur toutes les pages. Il devrait être, par exemple, « Agents — Frais médicaux CEM ». |
| K4 | Mineur | Les lignes de tableau sont focalisables, et Entrée ou Espace les sélectionne (bien), mais les flèches ne déplacent pas le focus d'une ligne à l'autre. `aria-selected` est posé sur des `tr` sans `role="row"` ni grille. |
| K5 | OK | `lang="fr"`, toutes les images ont un `alt`, tous les boutons ont un nom accessible, tous les champs ont un label, les modales ont `aria-modal` et `aria-labelledby`, le focus est visible. |
| — | À vérifier | Les contrastes des badges (« Retraité », « Agence ») et des boutons désactivés : mon calcul automatique n'est pas fiable avec les couleurs `oklch`. Une vérification avec un outil (axe, Lighthouse) est recommandée. |

## Concurrence et double soumission (API)

| # | Gravité | Constat |
|---|---|---|
| C1 | **Majeur** | **Deux validations ou refus simultanés** de la même PEC réussissent tous les deux (200 VALIDEE et 200 REFUSEE). L'état final dépend de l'ordre d'arrivée. Voir aussi D1. |
| C2 | **Majeur** | **5 créations identiques envoyées en même temps** → 5 PEC créées. Le serveur ne détecte aucun doublon (même bénéficiaire, même prestataire, même date, même acte). L'interface protège du double-clic, mais pas l'API. |
| C3 | Moyen | **Mise à jour perdue** : deux `PATCH` simultanés sur le même lieu → 200 et 200, et la seconde réponse annonce « Onglet B » alors que la valeur finale est « Onglet A ». Il n'y a ni contrôle de version (`updatedAt` ou `If-Match`), ni ETag. Deux gestionnaires peuvent s'écraser sans le savoir. |
| C4 | OK (mais 500) | Deux demandes de suppression simultanées sur la même ligne : une seule est créée. La seconde est bien refusée, mais en **500** au lieu de 409 (voir D19). |

## Données de test ajoutées

Agent 100090 « QATEST Jetable » (retraité) avec 3 conjoints et 3 enfants, prestataire 31 « Clinique QA5933 », PEC 168 (validée) et 5 PEC « Parallele QA5933 » (dont une refusée), demande de suppression 5 (annulée), lieu 13 renommé « Onglet A QA5933 ».
