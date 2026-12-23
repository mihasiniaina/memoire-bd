# 01 — Interface et ergonomie (21/12/2026)

> Ajouts du second passage :
> - **B12** : la modale « Nouveau lieu » ne place pas le focus dans le champ à l'ouverture. Il faut cliquer avant de taper.
> - **B13** : une confirmation est demandée avant de créer un simple lieu. C'est un clic de plus pour une action réversible.
> - **B14** : la saisie d'un doublon (« Antananarivo ») n'affiche aucun avertissement, et l'API l'accepte (voir 02).
> - **B15** : un libellé très long déborde du titre de la modale « Demande n° 4 » (barre de défilement horizontale).
> - **B16** : l'annulation de sa propre demande de suppression se fait sans confirmation, alors que la création d'un lieu en demande une. Le comportement est incohérent.
> - **B17** : un lieu composé uniquement d'espaces (créé via l'API) apparaît comme une ligne vide. Un nom qui commence par un espace se place en tête du tri A→Z.
> - Point positif : le texte `<img onerror>` est affiché comme du texte brut, sans être exécuté (pas de faille XSS dans les tableaux).
> - Point positif : l'interface masque « Approuver » sur ses propres demandes de suppression, et « Valider » sur une PEC refusée.

Environnement : front Vite `localhost:5173`, API NestJS `localhost:3000`, session Administrateur.
Écran testé : bureau 1211×908 et mobile 375×812.

## Bugs

| # | Gravité | Page | Constat | Reproduction |
|---|---|---|---|---|
| B1 | **Bloquant** | Prises en charge | L'aperçu d'une attestation affiche « Erreur interne du serveur ». `GET /attestations/162/preview` renvoie **500**. | Onglet *Toutes* → sélectionner la PEC 2026-162 → *Aperçu* |
| B2 | Majeur | Agents › Nouvel agent | Si on clique « Créer l'agent » avec un formulaire vide, rien ne semble se passer : les erreurs s'affichent tout en bas de la modale, hors de l'écran. Le focus ne va pas au premier champ en erreur, et aucun champ n'est surligné en rouge. | Nouvel agent → Créer l'agent |
| B3 | Majeur | Agents › Nouvel agent | Un message d'erreur montre le nom d'une contrainte de la base de données : « (contrainte chk_agent_affectation) ». L'utilisateur ne doit jamais voir ce détail technique. | Idem B2 |
| B4 | Moyen | Agents › Nouvel agent | Mise en page de la modale : le titre « 4. Carte professionnelle » déborde sous le pied de page (Annuler/Créer). Il y a aussi deux barres de défilement : celle de la modale et celle de son contenu. La hauteur du contenu est `max-h-[calc(92vh-82px)]` et ne tient pas compte du pied de page. | Ouvrir la modale sans défiler |
| B5 | Moyen | Menu latéral | Après un changement de page, l'ancien élément reste surligné environ 2 s : deux éléments paraissent actifs en même temps. Vu de PEC vers Référentiels et de Utilisateurs vers Demandes. | Cliquer d'une entrée du menu à une autre |
| B6 | Moyen | Prises en charge | Après sélection d'une ligne, les boutons Aperçu, Télécharger et Imprimer restent désactivés 1 à 2 s, sans indicateur de chargement. | Sélectionner une PEC |
| B7 | Moyen | Prises en charge | Changer d'onglet (À traiter → Toutes) modifie la barre d'outils : « Colonnes » change de ligne et le tableau se décale. Un clic peut alors tomber sur le mauvais élément (j'ai ouvert un filtre au lieu de sélectionner une ligne). | Cliquer sur *Toutes* puis aussitôt sur la 1re ligne |
| B8 | Mineur | Prises en charge › À traiter | Les compteurs se contredisent : « 0 sur 1 » en haut, « 0–0 sur 0 » en bas. Le message « Aucun résultat ne correspond aux filtres » laisse croire à un filtre de l'utilisateur, alors que c'est le filtre de l'onglet. Proposition : « Aucune prise en charge à traiter ». | Ouvrir l'onglet par défaut |
| B9 | Mineur | Journal des actions | Les compteurs des filtres (Toutes 50, Modification 48…) ne portent que sur la page affichée, alors que 307 actions existent. La recherche est elle aussi limitée à la page affichée. | Ouvrir le journal |
| B10 | Mineur | Journal | La validation d'une attestation porte l'étiquette « Modification ». Une création porte deux étiquettes : « Création » et « Modification ». | Lire les dernières lignes |
| B11 | Mineur | Page 404 | Le titre « NOT FOUND » est en anglais, dans une interface en français. | Ouvrir une URL inconnue (ex. `/prises-en-charge`) |

## Performance et chargement

| # | Constat | Piste |
|---|---|---|
| P1 | Requêtes en double au chargement : `/notifications?taille=20` et `/notifications/compteur` partent 2 fois, `/journal?...` aussi. | StrictMode en dev, ou deux composants qui utilisent la même requête avec des clés différentes : à vérifier en build de prod. |
| P2 | `/agents` charge toute la liste (≈27 Ko, 735 ms pour 41 agents). Le filtrage et la pagination se font côté client. | Pagination et filtres côté serveur avant que le volume réel arrive. |
| P3 | La page Agents lance 5 requêtes de référentiels (agences, directions, catégories…) en parallèle d'`/agents`, et `/auth/me` prend 400 ms. Écran « Chargement des agents… » d'environ 1 s. | Mettre les référentiels en cache (`staleTime` long avec React Query) et les précharger après la connexion. |
| P4 | La page PEC charge `/agents`, `/providers`, `/locations` et `/directions` en entier pour une seule attestation. | Faire renvoyer les libellés directement par l'endpoint `/attestations`. |

## Ergonomie et améliorations

1. **Hauteur des tableaux** : sur un écran de 908 px, seules 5 à 6 lignes sont visibles. Le tableau a sa propre barre de défilement, et la barre d'actions occupe environ 150 px sous lui. Il vaudrait mieux faire défiler la page entière, ou épingler la barre d'actions en bas sur une seule ligne.
2. **Pagination fixée à 10 lignes**, sans choix de la taille. Proposer 25, 50 ou 100.
3. **Mobile (375 px)** : seulement 2 lignes visibles. Les boutons d'action sur 4 lignes occupent la moitié de l'écran. Afficher la vue *Cartes* par défaut sous 768 px, et regrouper les actions dans un menu « ⋯ ».
4. **Barres d'outils qui passent à la ligne** (filtres, tri, colonnes) sur Agents, PEC et Journal : la mise en page change selon les filtres actifs. Proposer une barre fixe et réduire le libellé du tri à « Plus récent ».
5. **Onglets Référentiels** : « Agences » passe seul sur une deuxième ligne. Utiliser des onglets qui défilent horizontalement, ou un menu déroulant.
6. **Colonnes tronquées** dans le tableau PEC (« Nom et prénoms Ag… »). Ajouter une infobulle ou permettre d'élargir la colonne.
7. **Défilement horizontal** obligatoire dans les tableaux PEC, Prestataires et Bénéficiaires, alors que des colonnes secondaires pourraient être masquées par défaut.
8. **Formulaire Nouvel agent** : afficher les erreurs sous chaque champ, faire défiler jusqu'à la première erreur, et vérifier les champs dès qu'on les quitte.
9. **Actions désactivées** sans explication (ex. *Attestations* dans Bénéficiaires) : ajouter une infobulle qui dit pourquoi.

## Fonctionnel OK

- Session conservée, menu, fil d'Ariane, page 404 et bouton de retour.
- Filtre par colonne (Nom « rako » donne 10 résultats, recherche par contenu), puce de filtre et « Tout effacer ».
- Sélection d'une ligne et activation des actions sur Agents, Bénéficiaires et Prestataires.
- Onglets PEC et demandes de suppression, états vides.
- Référentiels, Utilisateurs et droits, Journal (périodes, pagination).
- Aucune erreur dans la console du navigateur.

## Non testé

- Les actions qui modifient les données (créer, modifier, supprimer, valider ou rejeter une PEC, inviter un utilisateur) : je ne les ai pas lancées, pour ne pas modifier la base.
- L'envoi de fichiers, l'impression et le PDF du journal.
- Les notifications en temps réel, et les rôles autres qu'Administrateur.
- La cause du 500 (B1) : la sortie du serveur Nest en cours n'était pas accessible.
