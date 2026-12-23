# Corrections restantes — 23/12/2026

Points des rapports de test (anciens rapports `docs/tests/01` à `04`, supprimés du dépôt et consultables dans l'historique git) qui ne sont pas encore corrigés. Tous les points bloquants et critiques sont corrigés. Il reste surtout de l'interface, de l'accessibilité et de la cohérence d'API, plus les erreurs annexes du registre `docs/erreurs-decouvertes.md`.

Chaque point sera corrigé l'un après l'autre : plan détaillé, validation, puis correction.

## A. Interface (front)

### B4 — Modale « Nouvel agent » : contenu caché et deux barres de défilement (Moyen)
- **Constat :** la hauteur du contenu est fixée à `max-h-[calc(92vh-82px)]`, une valeur qui ne compte pas le pied de page. Le bas du formulaire passe sous les boutons Annuler/Créer.
- **Correction :** construire la modale en trois zones (en-tête, corps, pied) dans une colonne flexible, où seul le corps défile. Cela se règle une fois dans `Modal.tsx`, donc pour toutes les modales.
- **Côté métier :** l'agent qui saisit voit toute la section « Carte professionnelle » avant de valider.

### B5 — Deux entrées du menu surlignées pendant environ 2 s (Moyen)
- **Constat :** l'entrée active est déduite de la page affichée, qui ne change qu'une fois la nouvelle page chargée. Ou alors c'est une transition CSS trop longue ; c'est à vérifier.
- **Correction :** surligner selon l'adresse visée (`NavLink` de React Router avec l'état `isPending`) et raccourcir la transition.
- **Côté métier :** l'utilisateur sait toujours où il se trouve.

### B6 — Boutons Aperçu, Télécharger et Imprimer désactivés 1 à 2 s sans indication (Moyen)
- **Constat :** au clic sur une ligne, les boutons attendent le détail de la PEC avant de s'activer.
- **Correction :** les activer dès la sélection, en se fiant au statut déjà présent dans la ligne, et afficher un indicateur pendant le chargement du PDF.
- **Côté métier :** l'utilisateur ne croit plus que le bouton est cassé.

### B7 — La barre d'outils change de taille quand on change d'onglet (Moyen)
- **Constat :** certains filtres n'existent que dans l'onglet « Toutes ». En apparaissant, ils font passer « Colonnes » à la ligne et décalent le tableau.
- **Correction :** garder une barre de hauteur fixe, avec des emplacements réservés ou des filtres masqués sans être retirés.
- **Côté métier :** on évite les clics qui tombent sur le mauvais élément, donc sur la mauvaise PEC.

### B8 — Onglet « À traiter » : compteurs contradictoires et message trompeur (Mineur)
- **Constat :** le compteur du haut porte sur les données brutes, celui du bas sur les données filtrées. Le message « Aucun résultat ne correspond aux filtres » s'affiche même quand c'est l'onglet qui filtre, pas l'utilisateur.
- **Correction :** une seule source pour les deux compteurs. Si aucun filtre de l'utilisateur n'est actif, afficher « Aucune prise en charge à traiter ».

### B9 et J3 — Journal : la recherche et les compteurs ne portent que sur la page affichée (Mineur, et Moyen pour J3)
- **Constat :** l'API ignore le paramètre `recherche` (le module journal ne le lit pas). Le front filtre donc seulement les 50 lignes de la page affichée.
- **Correction côté back :** traiter `recherche` dans la requête (comparaison insensible à la casse sur l'utilisateur, l'entité et le libellé) et ajouter un comptage par type d'action (`groupBy`).
- **Correction côté front :** utiliser ces résultats.
- **Côté métier :** le journal sert au contrôle, et il doit pouvoir retrouver une action parmi les centaines enregistrées.

### B10 — Journal : étiquettes d'action fausses (Mineur)
- **Constat :**
  - une validation est enregistrée comme « Modification », car c'est techniquement une mise à jour ;
  - une création produit deux lignes, la création puis la mise à jour du fichier joint.
- **Correction :** ajouter des types d'action métier (VALIDATION, REFUS) et ne garder qu'une ligne par création.
- **Côté métier :** la piste d'audit doit dire qui a validé quoi.

### B11 — Page 404 titrée en anglais (Mineur)
- **Correction :** afficher « Page introuvable » avec un lien de retour à l'accueil.

### UI5 — Une PEC datée de 2099 s'affiche sans alerte (Mineur)
- **Constat :** depuis D4/D5, l'API refuse les dates futures, mais les données saisies avant cette correction restent.
- **Correction :** afficher un badge « date incohérente » dans la liste, et lancer une requête de contrôle des données existantes.

## B. Accessibilité (front)

### K2 — Pas de lien « Aller au contenu » (Moyen)
- **Correction :** un lien visible seulement au clavier, placé en premier, qui mène à `<main id="contenu">`.
- **Côté métier :** un utilisateur au clavier ou avec un lecteur d'écran n'a plus à traverser tout le menu sur chaque page.

### K3 — Le titre de l'onglet du navigateur est toujours « frais-medicaux-cem-frontend » (Moyen)
- **Correction :** un titre par page, du type « Agents — Frais médicaux CEM », défini avec chaque route.

### K4 — Tableaux : les flèches ne déplacent pas le focus, et les rôles ARIA manquent (Mineur)
- **Correction :** navigation au clavier avec ↑, ↓, Début et Fin, et le rôle `grid` sur le tableau (ou retrait d'`aria-selected`).

## C. Performance

### P2 — `/agents` renvoie toute la liste, filtrée côté navigateur
- **Correction :** pagination et filtres côté serveur (`page`, `taille`, `recherche`, statut), avec une réponse `{donnees, total}` et le tableau du front branché dessus.
- **Côté métier :** c'est sans effet visible avec 41 agents, mais indispensable avec le vrai nombre d'agents.

### P3, P1, N3 — Référentiels rechargés à chaque page, requêtes envoyées deux fois
- **Constat :** les envois en double viennent probablement du `StrictMode` de React, qui n'agit qu'en développement ; c'est à vérifier sur un build de production.
- **Correction :** mettre les référentiels en cache pour une longue durée.

## D. API, sécurité et cohérence

### P6 — Les invitations n'acceptent que des adresses Gmail (Mineur, mais bloquant pour le métier)
- **Constat :** la règle est dans `src/common/utils/gmail.ts`, dans le DTO et dans les modales d'invitation du front.
- **Correction recommandée :** accepter toute adresse valide, avec une liste de domaines autorisés réglable par variable d'environnement (par exemple `INVITATION_DOMAINES`).
- **Côté métier :** le personnel du CEM a des adresses professionnelles.
- **À décider :** limiter à certains domaines, ou accepter toutes les adresses ?

### P3 (sécurité) — La variable `PERMISSIONS_ROLES_ACTIVES` n'est lue par aucun code
- **Correction :** la retirer de `.env.example`, pour qu'elle ne fasse pas croire qu'on peut désactiver les permissions.

### P7 — `GET /invitations` montre le `keycloakId` et le texte brut des erreurs Keycloak
- **Correction :** retirer ces champs de la réponse et ne garder qu'un statut lisible (« Échec d'envoi »).

### P9 — `PUT /groupes/{id}/roles` attend des codes, alors que le reste de l'API utilise des identifiants
- **Correction :** accepter les identifiants, ou les deux pendant une période de transition, et aligner le front.

### P2 (sécurité) — La lecture des structures ne demande aucune permission
- **Recommandation :** ne rien changer. Ce sont des référentiels dont tous les écrans ont besoin. Documenter ce choix dans le contrôleur.

### U6 — Désactiver deux fois un utilisateur répond « a été désactivé »
- **Correction :** répondre 409 avec « L'utilisateur est déjà désactivé », sur le même modèle que la retraite en double (A6).

### C4 — Deux demandes de suppression simultanées : la seconde répond 500
- Sans doute déjà réglé par D19/D20. À confirmer par un test.

## E. Erreurs annexes (registre `docs/erreurs-decouvertes.md`)

À traiter une fois les points ci-dessus terminés.

- **Environnement de développement, les plus utiles :**
  - E5 : `node_modules` partagé entre Windows et le conteneur ;
  - E6 : le mode watch ne voit pas les modifications faites depuis Windows ;
  - E19 : les modèles du PDF disparaissent du dossier compilé.
- **Qualité :**
  - E2 et E3 : erreurs `tsc` ;
  - E4 et E14 : import inutilisé, plugin vite redondant ;
  - E13 : `.gitattributes` manquant côté front ;
  - E17 : types d'API rangés dans le mauvais domaine.
- **Données et messages :**
  - E7 : index absents du schéma Prisma ;
  - E8 : SMTP par défaut pointant sur un Mailpit inexistant ;
  - E9 et E10 : noms techniques dans les messages ;
  - E11 : limite de taille écrite en dur ;
  - E12 : à décider ;
  - E20 : logo trop lourd ;
  - E18 : à surveiller.

## Ordre proposé

1. P6, avec P7, U6, P9 et P3 (sécurité).
2. B9, J3 et B10 (journal : recherche, compteurs, étiquettes), côté back puis front.
3. P2 et P3 (pagination des agents, cache des référentiels).
4. Interface : B4, B5, B6, B7, B8, B11 et UI5.
5. Accessibilité : K2, K3 et K4.
6. Registre E1 à E20, en commençant par E19, E5 et E6.
