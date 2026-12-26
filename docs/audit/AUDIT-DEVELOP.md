# Audit de l'application, par fonctionnalité

- **Date :** 26/12/2026
- **Branches :** `develop` du backend (`5ed2414`) et du frontend (`d372e84`)
- **Exclu :** l'assistant, encore en développement
- **Liste courte de ce qui est nécessaire :** [A-FAIRE-POUR-FONCTIONNER.md](A-FAIRE-POUR-FONCTIONNER.md)

## Résumé

L'application fonctionne pour l'essentiel : connexion, invitation par e-mail, agents, familles, prestataires, attestations avec PDF, validation, statistiques, journal et notifications en direct. Le code n'a pas été modifié.

**État au 26/12/2026 : SUP-1, SUP-2, TRA-1 et DRO-1 sont corrigés dans `develop`.** Règle retenue pour SUP-1 : une donnée en demande de suppression reste masquée et inutilisable, sauf dans l'examen des demandes ; l'agent s'affiche sans sa structure.

Quatre erreurs sont bloquantes : SUP-1, SUP-2, TRA-1 et DRO-1. Chacune a été reproduite, SUP-1 et SUP-2 au moins deux fois.

**Classement**
- **Bloquant :** une fonction ou l'application entière ne marche plus.
- **Erreur** (majeure ou simple) : le résultat est faux, trompeur ou risqué, mais on peut continuer.
- **Amélioration :** plus clair ou plus sûr, sans être nécessaire.
- **Optimisation :** plus rapide ou plus léger.

**Preuve**
- **Testé :** constaté sur l'application lancée.
- **Lu :** vu dans le code ou la configuration, non reproduit.

**Conditions :** base, file de messages et domaine Keycloak séparés, environ 50 agents, 150 bénéficiaires et 600 attestations fictives. Aucun e-mail réel n'a été envoyé.

---

## 1. Connexion et session

**Ce qui marche (testé) :** connexion, mauvais mot de passe refusé avec un message clair, déconnexion, protection CSRF, compte désactivé coupé tout de suite, activation du compte depuis l'e-mail d'invitation.

| N° | Type | Constat | Correction proposée | Preuve |
|---|---|---|---|---|
| AUT-1 | Erreur majeure (avant mise en ligne) | Aucune règle de mot de passe : « a1 » a été accepté à l'activation d'un compte. | `passwordPolicy` dans `scripts/keycloak-setup.sh` (longueur, historique). | Testé |
| AUT-2 | Erreur majeure (avant mise en ligne) | Le compte administrateur Keycloak a une valeur par défaut dans `docker-compose.yml` (E31). | Compte permanent, mot de passe fort, suppression du compte temporaire. | Lu |
| AUT-3 | Erreur majeure | Si Keycloak est réinstallé, `seed:securite` refuse l'administrateur (« déjà lié à une autre identité Keycloak »). Il faut vider `keycloak_id` en SQL. | Option de reliaison dans le script, et documentation. | Testé |
| AUT-4 | Erreur simple | Le premier administrateur est arrêté à la connexion : nom de famille vide (E23). Un invité voit son nom complet dans « Prénom » et doit saisir « Nom ». Tous deux peuvent continuer. | Demander nom et prénom séparément, et les envoyer à Keycloak. | Testé |
| AUT-5 | Erreur simple | Le message « Connexion réussie » reste affiché plus de 10 secondes (E34). Cause probable : le minuteur est annulé par `StrictMode`, donc en développement seulement. | Ne pas annuler les minuteurs dans `Toast.tsx`. | Testé en développement |
| AUT-6 | Amélioration | L'e-mail d'invitation a pour objet « Mettre à jour votre compte » et ne parle pas d'invitation. | Modèle d'e-mail dédié dans le thème. | Testé |
| AUT-7 | Optimisation | Les sessions expirées ne sont jamais supprimées de la base. | Nettoyage quotidien. | Lu |

## 2. Utilisateurs, rôles, groupes et invitations

**Ce qui marche (testé) :** les 15 actions interdites à un compte en lecture seule sont refusées (403). Un compte sans rôle ne voit que les référentiels. Le rôle ADMIN ne peut être ni modifié, ni désactivé, ni supprimé. L'envoi, le renvoi et l'annulation d'une invitation fonctionnent.

| N° | Type | Constat | Correction proposée | Preuve |
|---|---|---|---|---|
| DRO-1 | **Bloquant** | Un administrateur peut retirer son propre rôle (`PUT /utilisateurs/1/roles` avec une liste vide → 200, 0 permission restante) ou se désactiver. S'il est le dernier, l'application n'a plus d'administrateur. | Refuser (409) si aucun administrateur actif ne reste. | Testé |
| DRO-2 | Erreur majeure (sécurité) | Avec `utilisateurs.inviter`, on crée un compte ADMIN. Avec la gestion des groupes, on donne ADMIN à un groupe puis on s'y ajoute : 4 permissions deviennent 71. | Interdire d'attribuer un rôle qui dépasse ses propres permissions, dans l'invitation, les rôles et les groupes. | Testé |
| DRO-3 | Erreur majeure | Une invitation expirée reste « Expirée » même si la personne s'est connectée. L'annuler supprime alors son compte actif, y compris dans Keycloak. | Accepter l'invitation à la première connexion quel que soit son statut ; refuser l'annulation d'un compte déjà utilisé. | Testé |
| DRO-4 | Erreur simple | Désactiver deux fois un compte répond 200 (U6). | Répondre 409. | Testé |
| DRO-5 | Erreur simple | `GET /invitations` renvoie `keycloakId` et `derniereErreur` (P7). | Retirer ces champs. | Testé |
| DRO-6 | Erreur simple | Les rôles, groupes et affectations n'ont pas de contrôle de version : le dernier enregistrement écrase l'autre. | Ajouter `If-Match`. | Lu |
| DRO-7 | Erreur simple | La fenêtre de modification d'un utilisateur enregistre en trois appels. Si le deuxième échoue, une partie seulement est enregistrée. | Un seul appel transactionnel. | Lu |
| DRO-8 | Erreur simple | Si Keycloak échoue pendant une désactivation, l'erreur va seulement dans les logs. | L'afficher à l'administrateur et réessayer. | Lu |
| DRO-9 | Amélioration | L'écran dit « Gmail » alors que le serveur accepte une liste de domaines réglable (P6). | Lire la liste depuis l'API. | Lu |
| DRO-10 | Amélioration | `PUT /groupes/{id}/roles` attend des codes, le reste de l'API des identifiants (P9). | Uniformiser. | Testé |

## 3. Référentiels

**Ce qui marche (testé) :** les sept onglets, le refus des doublons de lieux et de prestations (accents compris), la version périmée (412), le refus de supprimer un lieu ou une prestation utilisés, avec un message précis.

| N° | Type | Constat | Correction proposée | Preuve |
|---|---|---|---|---|
| REF-1 | Erreur majeure | Agences et catégories d'agents acceptent un nom fait d'espaces. Les catégories acceptent aussi 400 caractères, et « AUD », « aud » et « ␣AUD␣ » comme trois valeurs. Les agences acceptent des noms en double. Même défaut d'espaces pour le nom d'un agent ou d'un prestataire. | Nettoyage, longueur et unicité, comme pour les lieux. | Testé |
| REF-2 | Erreur simple | Sans en-tête `If-Match`, une modification passe et écrase celle d'un autre (E26). L'interface l'envoie ; seuls les autres clients sont concernés. | Répondre 428 si l'en-tête manque. | Testé |
| REF-3 | Erreur simple | Le code d'une structure ou d'une catégorie supprimée ne peut pas être réutilisé : « La structure existe déjà », alors qu'elle est invisible. | Unicité limitée aux lignes actives, ou message qui l'explique. | Testé |
| REF-4 | Erreur simple | Des messages gardent « indiqué(e) » (E9) ou un nom technique, comme « (StructureOrganisationnelle) » (E10). | Libellés par entité. | Testé |
| REF-5 | Optimisation | Les référentiels sont rechargés à chaque page. | Cache plus long. | Lu |

## 4. Agents et familles

**Ce qui marche (testé) :** création, doublon de matricule, contrôle des images, mise à la retraite par son bouton, numérotation des enfants même avec quatre ajouts simultanés.

| N° | Type | Constat | Correction proposée | Preuve |
|---|---|---|---|---|
| AGE-1 | Erreur majeure | « Modifier » propose « Retraité », mais l'enregistrement échoue : « Un agent en activité doit avoir une structure et une fonction ». | Retirer ce choix, ou appeler `/retire`. | Testé à l'écran |
| AGE-2 | Erreur majeure | Le serveur accepte « Agence » avec une direction, l'inverse, et un service d'une autre direction. Le passage direction → agence garde l'ancien service. | Valider structure et service ensemble. | Testé |
| AGE-3 | Erreur simple | Vider le service ou l'observation d'un agent en envoyant `null` répond 204 sans rien changer. L'écran prévient (« Un champ vidé n'est pas effacé ») mais compte quand même « 1 champ modifié ». | Traiter `null` comme un effacement. | Testé (API), lu (écran) |
| AGE-4 | Erreur simple | Dates sans contrôle : entrée en 2090, entrée avant la naissance, agent né le mois dernier. | Règles d'ordre et d'âge minimal. | Testé |
| AGE-5 | Erreur simple | Dans « Modifier », le cadenas recouvre les premiers chiffres du matricule. Même cause que la loupe (E35). | Marge en style direct dans `form.tsx`. | Testé à l'écran |
| AGE-6 | Erreur simple | L'API laisse un retraité redevenir actif, alors que l'écran dit que c'est impossible. | Choisir une règle et l'appliquer au serveur. | Testé |
| FAM-1 | Erreur majeure | On peut ajouter un enfant à un agent supprimé ou en attente de suppression. Il apparaît dans les bénéficiaires sans agent. Aucune attestation ne peut lui être créée. | Vérifier l'agent avant l'ajout. | Testé |
| FAM-2 | À décider | Enfant plus âgé que l'agent, conjoint de 5 ans et second conjoint sont acceptés par le serveur. L'écran avertit seulement pour le second conjoint. | Fixer les règles avec le métier. | Testé |
| AGE-7 | Optimisation | `/agents` renvoie toute la liste (P2) et relit la structure agent par agent : 59 ms pour 48 agents. | Jointure, puis pagination. | Testé |

## 5. Prestataires et conventions

**Ce qui marche (testé) :** création, NIF et STAT en double, dates inversées, contrôle du PDF, prestation obligatoire, version périmée.

| N° | Type | Constat | Correction proposée | Preuve |
|---|---|---|---|---|
| PRE-1 | Erreur simple | Un nom fait d'espaces est accepté (voir REF-1) et donne une ligne vide dans la liste. | Nettoyer puis exiger. | Testé |
| PRE-2 | Erreur simple | Un message du formulaire cite la contrainte SQL `chk_prestataire_convention`. | Phrase compréhensible. | Lu |
| PRE-3 | Erreur simple | Un fichier trop lourd répond « Fichier trop volumineux » sans dire la limite (E11). | Indiquer la limite réglée. | Testé (image) |
| PRE-4 | Amélioration | Rien ne prévient quand une convention va expirer. | Notification à 30 jours. | Lu |

## 6. Bénéficiaires

**Ce qui marche (testé) :** liste, filtres, carte, observation, accès aux attestations et aux statistiques.

| N° | Type | Constat | Correction proposée | Preuve |
|---|---|---|---|---|
| BEN-1 | Amélioration | L'adresse de la page des attestations ne contient pas le bénéficiaire. Un lien copié ramène à la liste. | Mettre l'IDP dans l'adresse. | Testé à l'écran |

## 7. Attestations (prises en charge) et simulation

**Ce qui marche (testé) :** création avec PDF, doublon exact, prestation non couverte, refus avec motif obligatoire, double validation, modification interdite après décision, réutilisation interdite, six créations simultanées.

| N° | Type | Constat | Correction proposée | Preuve |
|---|---|---|---|---|
| ATT-1 | Erreur majeure | La validation ne vérifie pas la version. Une attestation modifiée après son affichage a été validée avec l'ancienne version (200). Le valideur approuve donc un contenu qu'il n'a pas vu. | `If-Match` sur validation et refus. | Testé |
| ATT-2 | Erreur majeure | Vider « Service du prestataire » affiche « Attestation modifiée », mais « Cardio » est toujours là. | Appliquer `null` dans `attestation.repository.ts`. | Testé à l'écran |
| ATT-3 | À décider | Un prestataire dont la convention a expiré en 2021 est accepté. | Refuser ou avertir. | Testé |
| ATT-4 | À décider | Une date d'utilisation dans 60 jours, après l'expiration, est acceptée. | Interdire les dates futures. | Testé |
| ATT-5 | Erreur simple | « Aperçu » reste actif pour une attestation refusée et ouvre « La prise en charge est introuvable », car son PDF est supprimé. | Désactiver le bouton et dire pourquoi. | Testé à l'écran |
| ATT-6 | Erreur simple | Le service accepte 255 caractères à l'écran, mais 50 en base. Le message est « trop longue », sans nommer le champ (E21). | Limite de 50 partout. | Testé |
| ATT-7 | Erreur simple | Le message sur les dates cite le champ technique `datePEC` (E9). | « Date de prise en charge ». | Testé |
| ATT-8 | Erreur simple | Si la photo d'une carte manque, le PDF est créé sans le signaler. | Prévenir l'utilisateur. | Lu |
| ATT-9 | Amélioration | La référence s'écrit « 2026 - 1 », « 2026 - 016 » ou « 2026-001 » selon l'endroit. | Un seul format. | Testé |
| ATT-10 | Optimisation | Chaque PDF pèse 488 Ko à cause du logo (E20). | Logo compressé. | Testé |
| ATT-11 | Optimisation | La liste renvoie tout : 642 Ko pour 610 attestations. | Pagination. | Testé |

## 8. Demandes de suppression

**Ce qui marche (testé) :** aperçu des éléments touchés, auto-approbation interdite, double approbation, deux demandes simultanées (201 puis 409, donc **C4 est corrigé**), blocage des modifications pendant l'attente, élément ajouté depuis la demande.

| N° | Type | Constat | Correction proposée | Preuve |
|---|---|---|---|---|
| SUP-1 | **Bloquant** | Une demande sur une agence ou une direction ayant des agents actifs fait répondre 409 à `GET /agents`. La page Agents est inutilisable pour tous jusqu'à la décision. La création d'attestation pour ces agents échoue aussi. Les sept autres types essayés (agent, enfant, prestataire, attestation, service, catégories) ne bloquent aucune liste ; conjoint, lieu et prestation n'ont pas été essayés sur ce point. Cause : `agent.read.ts` relit chaque structure avec une lecture qui refuse les éléments en attente. | Joindre la structure à la requête des agents, sans ce filtre. Règle aussi AGE-7. | Testé, 3 fois |
| SUP-2 | **Bloquant** | Approuver cette suppression répond 500. Le code retire la structure des agents, mais la contrainte `chk_agent_affectation` l'exige pour un agent actif. L'écran n'annonce pas les agents touchés. | Refuser la demande tant que des agents actifs y sont rattachés, avec leurs noms. | Testé, 2 fois (agence et direction) |
| SUP-3 | Erreur simple | La notification arrive en direct, mais la liste et son compteur ne bougent pas (E24). | Recharger la liste à la réception. | Testé à l'écran |
| SUP-4 | Erreur simple | La liste est limitée à 100 demandes, sans le dire. | Pagination. | Lu |
| SUP-5 | Amélioration | En base, « supprimé » s'appelle `rejete`, ce qui prête à confusion. L'écran dit « suppression définitive », alors que la ligne est conservée. | Renommer ; préciser le texte. | Testé |

## 9. Notifications

**Ce qui marche (testé) :** réception en direct, compteur, liste.

| N° | Type | Constat | Correction proposée | Preuve |
|---|---|---|---|---|
| NOT-1 | Erreur simple | Une alerte critique s'affiche en vert avec une coche, et recouvre la cloche (E27). | Couleur selon le niveau, autre emplacement. | Testé à l'écran |
| NOT-2 | Amélioration | La notification « suppression approuvée » n'est pas cliquable. | Ouvrir la demande. | Lu |

## 10. Journal des actions

**Ce qui marche (testé) :** périodes, pagination, PDF (1,7 s), contrôle des dates.

| N° | Type | Constat | Correction proposée | Preuve |
|---|---|---|---|---|
| JOU-1 | Erreur majeure | La recherche ne porte que sur les 50 lignes affichées (B9, J3). L'API ignore `recherche` : un mot inexistant renvoie 296 actions. L'écran le précise (« page affichée »). | Recherche et comptage au serveur. | Testé |
| JOU-2 | Erreur simple | Libellés techniques ou faux (B10) : « Callback OIDC et création de la session BFF », « Lister les invitations » compté comme modification, plusieurs lignes pour une création. | Libellés métier, une ligne par action. | Testé à l'écran |
| JOU-3 | Erreur simple | La loupe recouvre le début de « Rechercher » (E35), ici et dans Utilisateurs et droits. | Marge en style direct. | Testé à l'écran (journal) |

## 11. Statistiques

**Ce qui marche (testé) :** vue générale, 12 mois maximum, mois invalides refusés, affichage mobile. Les chiffres n'ont pas été recalculés à la main.

| N° | Type | Constat | Correction proposée | Preuve |
|---|---|---|---|---|
| STA-1 | Erreur simple | Les données de démonstration fusionnent les prestations (« Hospitalisation,Radiologie ») : `scripts/seed/02-metier.mjs` transforme une liste en texte. Les classements d'essai sont donc faux. | Envoyer chaque prestation séparément. | Testé |
| STA-2 | Amélioration | Le décalage de 3 heures est écrit en dur, et `today()` du frontend utilise l'heure UTC : entre minuit et 3 h, la date proposée est celle de la veille. | Fuseau `Indian/Antananarivo` partout. | Lu |

## 12. Points communs

| N° | Type | Constat | Correction proposée | Preuve |
|---|---|---|---|---|
| TRA-1 | **Bloquant** (installation neuve) | `npm ci` et `npm install` du frontend échouent : TypeScript 6 est installé, `openapi-typescript` exige la version 5. Contournement : `--legacy-peer-deps`. | Revenir à TypeScript 5.9 ou changer de version de l'outil. | Testé |
| TRA-2 | Erreur majeure (avant mise en ligne) | `SESSION_COOKIE_SECURE=false` est accepté en production. | Le refuser au démarrage. | Lu |
| TRA-3 | Erreur majeure (avant mise en ligne) | Failles connues dans les dépendances de production : backend 15 (1 critique, 12 élevées), frontend 2 élevées (`react-router`). | Mise à jour ciblée, puis tests. | Testé (`npm audit`) |
| TRA-4 | Erreur majeure | Le README du backend n'explique ni Keycloak, ni `seed:securite`, et renvoie à un document absent. | Guide d'installation complet. | Lu |
| TRA-5 | Erreur simple | Le script Keycloak envoie les e-mails vers `mailpit`, absent du compose (E8). | Ajouter Mailpit au compose. | Lu |
| TRA-6 | Erreur simple | Sept erreurs TypeScript dans les tests du backend (E2). Les 285 tests passent quand même. | Corriger les types. | Testé |
| TRA-7 | Amélioration | Aucun en-tête de sécurité, et la documentation de l'API est ouverte à tous. | `helmet`, et `/docs` fermé en production. | Testé |
| TRA-8 | Amélioration | Accessibilité : pas de lien « Aller au contenu » (K2), onglet toujours nommé « frais-medicaux-cem-frontend » (K3), pas de flèches dans les tableaux (K4), page 404 titrée « NOT FOUND » (B11). | Voir `corrections-restantes.md`. | Testé (K2, K3, B11), lu (K4) |
| TRA-9 | Amélioration | Sur téléphone, le tableau des prises en charge n'a presque plus de hauteur : filtres et boutons occupent l'écran. | Vue « Cartes » par défaut sur mobile. | Testé à l'écran |
| TRA-10 | Amélioration | Aucune vérification automatique (CI) dans le dépôt backend. | Compilation et tests à chaque envoi. | Lu |

---

## 13. Anciennes erreurs revérifiées

### Registre E1 à E35

| État | Numéros |
|---|---|
| Déjà marquées corrigées, non rejouées | E1, E15, E16, E22 |
| Toujours présentes (testé) | E2, E3, E9, E10, E11, E13, E17, E20, E21, E23, E24, E26, E27, E34 (en développement), E35 |
| Toujours présentes (lu) | E4, E5, E6, E8, E14, E28, E31 |
| Non reproduites | E7 (schéma et migrations concordent), E18 (seul le PDF du journal et la première attestation dépassent 500 ms), E19, E33 |
| N'est plus vraie | E25 : le domaine Keycloak en service n'utilise plus `mailpit` |
| À décider | E30 (confirmée) |
| Non vérifiées | E12, E29, E32 |

### `corrections-restantes.md`

| État | Points |
|---|---|
| Corrigé | C4 |
| Corrigé côté serveur, reste l'écran | P6 |
| Toujours présents | B9/J3, B10, B11, K2, K3, K4, P2 (performance), P3 (variable `PERMISSIONS_ROLES_ACTIVES`), P7, P9, U6 |
| Sans correction prévue | P2 (sécurité) : lecture des référentiels sans permission, confirmée |
| Non vérifiés | B4, B5, B6, B7, B8, UI5, P1, P3 (cache), N3 |

## 14. Ce que l'audit ne couvre pas

- Expiration d'une session après une longue inactivité, et rattrapage des notifications après une coupure.
- Exactitude de chaque chiffre des statistiques, et contenu du PDF ligne par ligne.
- Déploiement réel en HTTPS, et charge avec beaucoup d'utilisateurs.
- Lecteur d'écran, et navigateurs autres que Chromium.
- À l'écran, toutes les pages principales ont été ouvertes, mais seuls les parcours signalés « à l'écran » ont été joués jusqu'au bout. Le reste a été testé par l'API.
