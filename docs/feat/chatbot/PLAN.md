# Assistant (chatbot) : plan

- Branche : `feat/chatbot`, dans `memoire-bd` et `memoire-fd`, créée depuis le dernier commit de `develop` (`5ed2414` et `d372e84`).
- Statut : **révisé avec vos recommandations** (Gemini gratuit, page dédiée, droits, erreurs lisibles, éléments interactifs, gestion des conversations, questions de précision, champ d'action). Aucun code n'est encore dans `src/`.
- Tests avec la vraie API : à l'étape 8, quand la clé Gemini sera fournie.
- Démarche d'implémentation, étape par étape : [DEMARCHE.md](DEMARCHE.md).
- Code complet : [CODE.md](CODE.md).
- Esquisses : `memoire-fd/docs/chatbot/esquisses/`.

## 1. En bref

L'assistant a sa propre page, « Assistant », dans le menu. L'utilisateur écrit en français. Le modèle de langage choisit un **outil** dans une liste fermée, le backend l'exécute avec les droits de cet utilisateur, et le modèle rédige la réponse.

- Pour **lire** (suivis, statistiques, journal), l'outil s'exécute tout de suite.
- Pour **agir** (demander, valider, modifier…), l'outil prépare une carte. Rien n'est écrit avant le clic sur « Confirmer ».
- Pour **interagir**, l'assistant crée lui-même un élément (formulaire, liste à filtrer, comparateur, simulateur…), ouvert à côté de la conversation, comme les artefacts de Claude.

Le modèle n'a jamais accès à la base de données. Il ne peut pas dépasser les droits de l'utilisateur. Quand il ne peut pas répondre, l'application dit pourquoi et quoi faire.

## 2. Choix

Les six choix sont décidés. Les choix 2 et 3 l'ont été le 25/12/2026, avec les options recommandées.

### Choix 1 : le modèle de langage (décidé : Gemini, offre gratuite)

| Modèle gratuit avec appel d'outils | Pour l'assistant |
|---|---|
| **`gemini-helium` (proposé)** | Stable, sorti le 18/12/2026. C'est le modèle des exemples officiels d'appel d'outils |
| `gemini-3.5-flash-lite` | Stable, plus rapide, pensé pour les tâches simples. À comparer à l'étape 8 |
| `gemini-4-hydrogen`, `gemini-3.8-flash` | Stables, gratuits aussi. Solutions de rechange |

Le modèle se change par `ASSISTANT_MODELE`, sans toucher au code. Le fournisseur est isolé derrière un port (`ModeleLangage`).

**Ce que « gratuit » implique**

1. **Les données ne sont pas protégées.** Les conditions disent que des personnes peuvent lire les questions et les réponses, que Google s'en sert pour améliorer ses produits, et demandent de ne pas y envoyer d'informations sensibles, confidentielles ou personnelles. **Avec l'offre gratuite, l'assistant ne doit donc lire que des données factices.** Pour les vrais agents, il faudra l'offre payante (Google n'y utilise pas les données pour ses produits) ou un modèle local.
2. **Le nombre de demandes est limité**, par minute et par jour, **pour toute l'application** et non par personne. La documentation ne donne pas les chiffres de ces modèles : ils se lisent dans AI Studio une fois le compte créé. Le compteur du jour repart à minuit, heure du Pacifique, soit 11 h à Madagascar (10 h pendant l'heure d'été américaine).
3. Une question consomme au moins deux demandes : une pour choisir l'outil, une pour rédiger la réponse.
4. Les conditions réservent le service à un usage professionnel, par des adultes, et interdisent l'avis médical : il est hors du champ d'action de l'assistant. Madagascar est dans les pays autorisés.

L'historique n'est pas confié à Google (`store: false`) : il reste dans notre base.

### Choix 2 : comment l'assistant agit (décidé : A, toujours confirmer)

| Option | Principe | Avis |
|---|---|---|
| **A. Proposer puis confirmer (recommandé)** | Le serveur prépare une carte avec les vraies valeurs, l'utilisateur confirme | Une erreur du modèle ne modifie rien. Un clic de plus |
| B. Exécution directe | Le modèle écrit dès qu'on le lui demande | À écarter : une phrase mal comprise valide la mauvaise attestation |
| C. Lecture seule | Aucun outil d'action | Plus simple, mais ne répond pas à l'objectif |

### Choix 3 : actions de l'assistant (décidé : B, sauf les rôles et les suppressions)

| Option | Contenu |
|---|---|
| A. Sept actions courantes | Demander, valider et refuser une attestation ; modifier un agent ; ajouter un lieu ou une prestation ; demander une suppression |
| **B. Tout ce que fait l'application, sauf la gestion des rôles et les demandes de suppression (décidé le 25/12/2026)** | 34 actions, en quatre livraisons, toujours selon les droits de la personne et après confirmation |

Pour les rôles et les droits, l'assistant explique que, pour plus de sécurité, cela se fait dans la page « Utilisateurs et droits ». Le détail est dans [DEMARCHE.md](DEMARCHE.md), étape 6.

### Choix 4 : emplacement (décidé : page dédiée)

La page `/assistant` apparaît dans le menu, section « Suivi ». Elle remplace le panneau latéral proposé avant : une seule interface à maintenir. Elle contient :

- les conversations passées, avec une recherche et un bouton « … » pour renommer, épingler ou supprimer ;
- un bouton « Masquer les conversations » / « Afficher les conversations » au-dessus de cette liste ;
- la conversation ouverte ;
- au départ, la liste de ce que l'assistant sait faire, avec un cadenas et le nom du droit manquant sur ce qui est fermé à l'utilisateur.

| Situation | Liste des conversations |
|---|---|
| Ordinateur | Affichée au départ. Le navigateur retient ensuite le choix de l'utilisateur |
| Élément interactif ouvert | Masquée pour lui laisser la place ; le bouton la fait revenir |
| Téléphone | Masquée au départ, et de nouveau après le choix d'une conversation |

Quand la liste est masquée, « Nouvelle conversation » reste accessible à côté du bouton.

Changer de page pendant une réponse l'interrompt. La conversation se rouvre depuis la liste.

### Choix 5 : conservation et gestion des conversations (décidé : sans limite de durée)

Une conversation est gardée tant que son auteur ne la supprime pas. Il n'y a pas de suppression automatique.

| Bouton | Effet |
|---|---|
| Renommer | Change le nom, 120 caractères au plus. Au départ, le nom est le début de la première question |
| Épingler / Désépingler | Garde la conversation en haut de la liste |
| Supprimer | Après confirmation, efface pour toujours les messages, les cartes et les éléments. Les actions déjà faites restent dans l'application et dans le journal |

Comme la liste ne se vide plus seule, elle s'affiche par 30, avec « Afficher les plus anciennes », et une recherche porte sur les noms, les questions et les réponses. Renommer ou épingler ne change pas la date.

À savoir :

- Les conversations peuvent contenir des noms et des soins. Sans limite de durée, elles s'accumulent dans la base et ses sauvegardes : à signaler au responsable de la CEM avant un usage réel.
- Les données lues par les outils ne sont pas enregistrées à part ; seul ce que l'assistant en écrit reste dans le texte.
- Supprimer le compte d'un utilisateur supprime aussi ses conversations.
- « Sans limite » concerne la conservation. L'assistant ne relit toujours que les 20 derniers messages d'une conversation pour répondre.

### Choix 6 : éléments interactifs (décidé : créés par l'assistant)

L'assistant écrit le HTML et le JavaScript de l'élément. Il n'est pas limité à une liste de modèles prévus d'avance : il peut créer ce que la demande appelle.

| Demande | Élément possible |
|---|---|
| « Aide-moi à traiter les attestations en attente » | Liste à filtrer, avec un bouton « Valider » par ligne |
| « Je veux demander une attestation » | Formulaire dont les prestations suivent le prestataire choisi |
| « Compare les prestataires » | Graphique avec choix de la mesure et seuil à régler |

L'utilisateur peut ensuite demander une modification (« ajoute une colonne ville ») : l'élément ouvert est renvoyé au modèle, qui en crée une nouvelle version. L'ancienne reste dans la conversation.

**Ce code n'est pas sûr par nature** : le modèle peut se tromper, ou être influencé par un texte de la base. Il s'exécute donc dans un cadre isolé, sans réseau, sans session et sans accès à la page. Son seul contact avec l'application est l'objet `assistant` :

| Fonction | Effet | Contrôle |
|---|---|---|
| `assistant.lire(outil, arguments)` | Lit des données | Droits de l'utilisateur, 30 lectures par ouverture |
| `assistant.preparer(outil, arguments)` | Affiche une carte à confirmer | Clic récent exigé, puis droits, puis confirmation **hors** de l'élément |
| `assistant.repondre(texte)` | Envoie un message dans la conversation | Clic récent exigé |

Un élément ne peut donc jamais confirmer une action. Lire et préparer ne consomment pas de demande Gemini : les données vont du serveur au navigateur.

## 3. Plan métier

### Qui peut faire quoi

Une permission s'ajoute : `assistant.utiliser`, donnée à ADMIN par la migration. Elle ouvre la page et rien de plus ; sans elle, l'entrée du menu est grisée avec un cadenas. Chaque outil exige **en plus** la permission de la page équivalente.

| Besoin | Outil | Permission exigée |
|---|---|---|
| Trouver une personne | `rechercher_personnes` | `beneficiaires.lire` |
| Trouver un prestataire | `rechercher_prestataires` | `prestataires.lire`, `lieux.lire` |
| Suivre les attestations | `rechercher_attestations` | `attestations.lire` |
| Récapituler les suivis | `statistiques_attestations` | `statistiques.lire` |
| Soins d'une personne | `statistiques_beneficiaire` | `statistiques.beneficiaires` |
| Récapituler le journal | `resumer_journal` | `journal.lire` |
| Détail du journal | `lire_journal` | `journal.lire` |
| Demander une attestation | `demander_attestation` | `attestations.creer` |
| Valider / refuser | `valider_attestation`, `refuser_attestation` | `attestations.approuver` / `attestations.rejeter` |
| Modifier un agent | `modifier_agent` | `agents.modifier`, `agents.lire` |
| Ajouter un lieu / une prestation | `ajouter_lieu`, `ajouter_prestation` | `lieux.creer` / `prestations.creer` |

### Comment les droits sont appliqués

Le modèle ne décide jamais d'un droit. Le serveur contrôle quatre fois :

1. **Avant la question** : seuls les outils permis sont donnés au modèle. Il reçoit aussi le nom des outils interdits, pour pouvoir dire pourquoi il refuse.
2. **À l'appel d'un outil** : le droit est revérifié, même si le modèle invente un appel.
3. **À la confirmation** : le droit est relu. S'il a été retiré entre-temps, l'action est refusée.
4. **Dans le cas d'usage** : les règles métier de l'application restent en place.

Le message de refus est écrit par le serveur avec le nom du droit, tel qu'il apparaît dans « Utilisateurs et droits ». Si le modèle annonce un refus à tort, le serveur le corrige : l'outil est permis, il doit l'utiliser.

### Demandes vagues : l'assistant pose des questions

Quand il manque une information qui change la réponse, l'assistant demande avant de chercher. Il ne devine pas.

| L'utilisateur écrit | Questions posées |
|---|---|
| « Récapitule-moi le journal d'actions » | Sur quelle période ? Que voulez-vous voir : un récapitulatif général, l'activité par utilisateur, le détail ? |
| « Montre les soins de RAKOTO » (deux personnes) | Quelle personne ? |
| « Résume le journal de novembre 2026 » | Aucune : la demande est claire |

- **Depuis l'étape 5 bis**, quand la fonction est claire et qu'il lui manque un paramètre, l'assistant affiche le moyen de le donner (période, personne, prestataire, liste, texte) au lieu d'une question. Les questions à choix restent pour les cas où il hésite entre deux fonctions.
- Les réponses proposées sont des boutons. L'utilisateur peut aussi écrire la sienne.
- Toutes les questions sont posées en une fois : 3 au plus, avec 2 à 5 réponses chacune.
- Si l'utilisateur répond « comme tu veux », l'assistant prend le mois en cours et un récapitulatif général, et le dit.
- Une réponse à ces questions consomme aussi le quota commun de Gemini.

### Champ d'action

L'assistant s'occupe uniquement de la gestion des frais médicaux de la CEM dans l'application : agents et familles, prestataires, attestations, statistiques, journal, lieux et prestations. Pour le reste, il prévient l'utilisateur et ne donne aucune réponse, même partielle.

| Cas | Exemple | Message |
|---|---|---|
| Hors du champ | Recette, traduction, actualité, code, avis médical ou juridique | « Hors de mon champ d'action », avec des exemples de ce que **cet utilisateur** peut demander |
| Dans le champ, sans fonction | Envoyer un e-mail à une clinique | « Fonction non disponible » |
| Rôles et droits | « Donne le rôle administrateur à Rabe » | Pour plus de sécurité, passer par la page « Utilisateurs et droits » |
| Suppression | « Supprime l'agent 102 » | Se fait dans la page de l'élément, suivi dans « Demandes de suppression » |
| Dans le champ, sans le droit | Modifier un agent | « Accès refusé », avec le nom du droit |

Si une seule partie de la demande est hors du champ, il traite l'autre. Il répond normalement à une salutation ou à « que sais-tu faire ? ».

**Ce qui est garanti et ce qui ne l'est pas.** Le serveur garantit qu'aucune action n'est faite hors de la liste d'outils et des droits. Reconnaître qu'une demande est vague ou hors sujet dépend du modèle, guidé par la consigne : il peut se tromper. La grille de l'étape 8 le mesure.

### Messages d'erreur

Chaque message dit ce qui se passe, puis quoi faire. Aucun texte technique n'arrive à l'écran.

| Situation | Titre affiché | Que faire | Bouton « Réessayer » |
|---|---|---|---|
| Droit manquant | Accès refusé | Le nom du droit, à demander à un administrateur | non |
| Demande sans rapport avec l'application | Hors de mon champ d'action | Demander autre chose ; des exemples permis sont donnés | non |
| Aucune fonction pour cette demande | Fonction non disponible | Utiliser la page de l'application ; rien n'a été fait | non |
| Trop de demandes par minute (Gemini) | Trop de demandes en même temps | Attendre une minute | oui |
| Quota gratuit du jour épuisé (Gemini) | Limite du jour atteinte | Revenir après 11 h | non |
| Conversation refusée car trop volumineuse | Conversation trop longue | Commencer une nouvelle conversation | non |
| Réponse coupée par la limite de jetons | Réponse incomplète | Poser une question plus précise | non |
| Plus de 8 étapes de recherche | Demande trop complexe | Une question à la fois | non |
| Contenu bloqué par Google | Demande refusée par le service | Reformuler, ou utiliser la page | non |
| Clé absente, invalide ou modèle inconnu | Assistant mal configuré | Prévenir un administrateur | non |
| Panne ou délai dépassé (déjà retenté une fois) | Assistant indisponible | Attendre quelques minutes | oui |
| Réponse du modèle illisible | Réponse inutilisable | Réessayer ou reformuler | oui |
| Réseau coupé pendant la réponse | Connexion interrompue | Vérifier la connexion | oui |
| Élément interactif en panne | Cet élément a rencontré un problème | Bouton « Demander une correction » | non |
| Élément bloqué, ou qui tente de quitter sa page | Il a été arrêté | Le recharger ou le fermer | non |
| Erreur de l'application | Erreur inattendue | Réessayer, puis prévenir un administrateur | oui |

**Limite connue.** La documentation de Gemini ne donne pas le code renvoyé quand une conversation dépasse la taille permise (environ un million de jetons). L'historique relu est borné à 20 messages, donc le cas est improbable. S'il arrivait avec un code générique, l'utilisateur lirait « Réponse inutilisable ».

### Règles

1. Un chiffre vient toujours d'un outil. Les statistiques sont celles de la page Statistiques, calculées par le même service.
2. Sans période précisée, l'assistant la demande. Si l'utilisateur le laisse choisir, il prend le mois en cours et le dit. La période est limitée à 12 mois, comme dans les pages.
3. Si deux personnes portent le même nom, l'assistant demande laquelle.
4. Une action n'existe qu'après confirmation. La proposition expire après 10 minutes et ne sert qu'une fois.
5. Si les données ont changé entre la carte et le clic, l'action est refusée et rien n'est fait.
6. Les règles métier existantes restent valables : doublon d'attestation, prestation couverte, convention, transitions de statut.
7. Le journal nomme l'utilisateur qui a confirmé et ajoute « (assistant) » à l'action. Les notifications partent comme d'habitude.
8. L'assistant ne fait ni gestion des rôles, ni demande de suppression : il indique la page où les faire.
9. Chacun ne voit, ne renomme et ne supprime que ses propres conversations.
10. Aucune limite de questions par personne (décision D10). La limite gratuite de Gemini est commune : une seule personne peut l'épuiser pour la journée.
11. L'en-tête d'un élément est affiché par l'application : « Créé par l'assistant. N'y saisissez pas de mot de passe. »
12. Un élément lit ses données à chaque ouverture, avec les droits du moment. La consigne demande au modèle de ne pas y écrire de chiffres ni de noms, mais aucun contrôle ne peut le garantir : la grille de l'étape 8 le vérifie.

### Scénarios de référence

| L'utilisateur écrit | Ce qui se passe |
|---|---|
| « Combien d'attestations sont en attente ce mois-ci ? » | Lecture, puis le total et les premières de la liste |
| « Récapitule-moi le journal d'actions » | Deux questions à cliquer (période, contenu), puis le récapitulatif |
| « Donne-moi une recette de cuisine » | « Hors de mon champ d'action » ; aucune recette |
| « Résume le journal du mois dernier » | Total, par utilisateur et par type d'action |
| « Quels prestataires faut-il examiner ? » | Reprend l'avis de la page Statistiques et sa raison |
| « Valide l'attestation 412 » | Carte avec bénéficiaire, prestataire, prestation et date, puis confirmation |
| « Refuse la 413 » | L'assistant demande le motif avant de préparer la carte |
| « Crée un agent » | Explique qu'une carte professionnelle est obligatoire et renvoie vers la page Agents |
| « Supprime l'agent 1042 » | Carte listant tout ce qui serait supprimé ; la demande attend l'accord d'une autre personne |
| « Modifie l'agent 1042 », sans le droit | « Accès refusé », avec le nom du droit manquant |
| « Aide-moi à traiter les attestations en attente » | Liste interactive ; un clic sur « Valider » affiche la carte, et la liste se met à jour après confirmation |
| « Envoie un e-mail à la clinique » | « Fonction non disponible » ; rien n'a été fait |

## 4. Plan technique

### Déroulement

```mermaid
sequenceDiagram
    actor U as Utilisateur
    participant F as Page (React)
    participant A as AssistantController
    participant C as ConversationService
    participant M as Gemini
    participant O as Outils (cas d'usage existants)

    U->>F: Valide l'attestation 412
    F->>A: POST /assistant/messages (cookie + CSRF)
    A->>C: droits, quota, historique
    C->>M: consigne + outils permis + messages
    M-->>C: appel valider_attestation(412)
    C->>O: preparer (lecture seule)
    O-->>F: carte de confirmation
    C->>M: « proposition affichée, rien n'est fait »
    M-->>F: texte de la réponse
    U->>F: Confirmer
    F->>A: POST /assistant/actions/:id/confirmation
    A->>O: droits revérifiés, puis executer
    O-->>F: résultat (journal et notifications)
```

### Choix techniques

| Sujet | Décision | Raison |
|---|---|---|
| Boucle d'outils | Écrite dans le backend, 8 étapes au plus | Il faut les droits de chacun, la confirmation et des données de santé qui restent sous contrôle |
| Requêtes SQL par le modèle | Écartées (déjà décidé dans le plan de suivi, choix 3) | Risque de chiffres faux et d'accès hors droits |
| Outils | Appellent les cas d'usage, pas les routes HTTP | Mêmes règles, mêmes transactions, mêmes notifications |
| API | Interactions API de Gemini, SDK officiel `@google/genai` | C'est l'interface que Google recommande pour le nouveau code |
| Refus | Outil `signaler_limite`, toujours fourni au modèle | Le modèle signale (droit, fonction ou champ), le serveur vérifie et rédige le message |
| Questions de précision | Outil `demander_precision` ; la boucle s'arrête dès qu'il est appelé | Boutons fiables, forme vérifiée par le serveur, pas d'appel de plus au modèle avant la réponse |
| Arguments | Schéma JSON côté modèle, puis `class-validator` côté serveur | Le modèle est un client comme un autre : on ne lui fait pas confiance |
| Réponse en direct | `POST` qui renvoie un `text/event-stream` | `EventSource` ne fait que du GET, sans jeton CSRF |
| Historique | Texte des 20 derniers messages | Moins de données gardées et envoyées. Changer de modèle ne casse pas les conversations. Le modèle rappelle l'outil s'il a besoin d'une donnée |
| Signatures de Gemini | Rendues telles quelles pendant une réponse, jamais enregistrées | Google exige de renvoyer les étapes de raisonnement sans les modifier |
| Panne passagère | Une seule nouvelle tentative, jamais après une limite atteinte | Insister sur un quota épuisé ne sert à rien |
| Résultats d'outils | Champs utiles seulement, 30 lignes, 20 000 caractères | Moins de données personnelles envoyées, coût maîtrisé |
| Éléments interactifs | HTML du modèle dans une `iframe` en `sandbox="allow-scripts allow-forms"`, sans `allow-same-origin`, avec une CSP `default-src 'none'` | L'isolement du navigateur protège mieux qu'un filtre du HTML |
| Lien avec l'application | `postMessage`, trois fonctions, forme de chaque appel vérifiée | Surface réduite, testable seule |
| Activation | `ASSISTANT_ACTIF=false` par défaut | Le module n'est pas chargé tant qu'on ne le demande pas |

### Données : schéma `assistant`

| Table | Contenu |
|---|---|
| `conversations` | Propriétaire, titre, épinglée ou non, date du dernier message |
| `messages` | Texte de la question ou de la réponse, moyens affichés ou choix faits (`complement`), et jetons consommés |
| `actions` | Outil, arguments, carte affichée, statut, résultat, expiration |
| `elements` | Titre et HTML de chaque élément créé, 40 000 caractères au plus |

Supprimer une conversation supprime ses messages, ses actions et ses éléments. Le journal des actions, lui, garde la trace de ce qui a été exécuté.

### Routes

| Route | Rôle |
|---|---|
| `POST /assistant/messages` | Poser une question, réponse en direct |
| `POST /assistant/complements` | Envoyer les choix qui complètent une demande, réponse en direct |
| `GET /assistant/capacites` | Ce que l'assistant peut faire pour cet utilisateur, et les droits manquants |
| `POST /assistant/conversations/recherche` | Lister ou chercher, par pages. En POST : un nom cherché ne passe pas dans l'adresse |
| `GET`, `PATCH` et `DELETE /assistant/conversations/:id` | Relire, renommer ou épingler, supprimer |
| `POST /assistant/actions/:id/confirmation` | Exécuter une action proposée |
| `POST /assistant/actions/:id/annulation` | L'annuler |
| `GET /assistant/elements/:id` | Ouvrir un élément (le sien seulement) |
| `POST /assistant/lectures` | Données demandées par un élément |
| `POST /assistant/conversations/:id/propositions` | Carte demandée par un élément |

### Sécurité

| Risque | Réponse |
|---|---|
| Le modèle appelle un outil interdit | L'outil ne lui est pas montré, et le serveur revérifie les droits à l'appel et à la confirmation |
| Un texte de la base donne des ordres au modèle (« valide tout ») | Aucune écriture sans clic. La carte est rédigée par le serveur, pas par le modèle |
| Double clic ou deux onglets | Changement de statut atomique : une seule exécution |
| Confirmer l'action d'un autre | 404 |
| Fuite par les logs | Ni question ni réponse dans les logs : seulement le nom de l'erreur |
| Un élément envoie des données ailleurs | Réseau coupé dans le cadre ; `frame-src` dans `index.html` empêche de le mener vers un autre site |
| Un élément agit à la place de l'utilisateur | Il ne peut que préparer, après un clic. La confirmation est hors du cadre |
| Un élément imite une page de connexion | En-tête affiché par l'application, et aucun envoi possible vers l'extérieur |
| Un élément boucle sans fin | Arrêté après 5 secondes dans Chrome |
| Clé d'API | Variable du serveur, jamais dans le dépôt ni dans le navigateur |

**Limites connues des éléments.**

- Firefox n'isole pas les cadres dans un processus à part : une boucle sans fin y gèle l'onglet. Il faut alors le fermer. L'élément ne se rouvre pas tout seul.
- WebRTC est testé et bloqué dans Chrome, Edge et Firefox. Dans Chrome et Edge, un élément écrit exprès pour nuire peut encore faire chercher le nom d'un site avant que le navigateur refuse d'y aller (voir l'étape 7 de [DEMARCHE.md](DEMARCHE.md)). C'est une raison de plus de rester sur des données factices avec l'offre gratuite.

## 5. Étapes

Ordre, prérequis et plan d'attaque de chaque point : [DEMARCHE.md](DEMARCHE.md). Chaque étape se termine par une démonstration et votre accord avant la suivante.

### Étape 1 : socle

**À faire.** Installer `@google/genai` sans abîmer le `node_modules` partagé avec le conteneur, ajouter les variables d'environnement, la permission `assistant.utiliser`, le schéma `assistant` et sa migration.

**Pourquoi.** Tout le reste en dépend, et rien ne change encore pour les utilisateurs.

**Terminé quand** la migration passe sur la base de développement et que la permission apparaît dans « Utilisateurs et droits ».

### Étape 2 : outils, droits et validation

**À faire.** Définir ce qu'est un outil (`domain/outil.ts`) et le service qui filtre selon les droits et valide les arguments.

**Pourquoi.** C'est la barrière de sécurité : on la teste seule, avant de brancher un modèle.

```ts
repartir(utilisateur: UtilisateurAuthentifie) {
  return this.outils.map((outil) => ({
    outil,
    manquants: droitsManquants(outil, utilisateur.permissions), // noms français, [] si permis
  }));
}
```

La même fonction sert à choisir les outils donnés au modèle, à expliquer un refus et à remplir la page : les trois ne peuvent pas se contredire.

Un outil de lecture a `executer`. Un outil d'action a `preparer` (lit et décrit) et `executer` (écrit) : le type impose la séparation.

**Terminé quand** les tests montrent qu'un droit manquant masque l'outil, bloque l'appel et donne le bon message.

### Étape 3 : outils de lecture

**À faire.** Les sept outils de lecture. Deux ajouts dans l'existant :

- `StatistiquesService` : l'avis sur les prestataires était calculé dans le contrôleur. On l'en sort pour que la page et l'assistant donnent la même réponse ;
- `JournalService.resumer` : le journal ne savait que lister. Il compte maintenant par utilisateur, par action et par jour, en SQL.

**Pourquoi un résumé en SQL.** Sur la base de développement, une page de 20 actions pèse en moyenne 42 000 caractères, et jusqu'à 397 000, car une action peut toucher plus de 1 000 lignes. Le modèle ne peut pas compter là-dessus sans se tromper ni coûter cher. Pour la même raison, `lire_journal` ne donne que les premiers éléments de chaque action, avec leur nombre total.

**Terminé quand** les chiffres rendus par les outils égalent ceux des pages Statistiques et Journal sur trois périodes.

### Étape 4 : moteur de conversation

**À faire.** Le port `ModeleLangage`, l'adaptateur Gemini, le catalogue d'erreurs, la consigne, la boucle, les routes, la gestion des conversations.

**Pourquoi.** La boucle est le cœur du function calling :

```ts
for (let etape = 0; etape < ETAPES_MAXIMUM; etape++) {
  const reponse = await this.modele.generer(demande, surTexte, signal);
  if (reponse.probleme) throw new ErreurAssistant(reponse.probleme); // coupée ou illisible
  if (reponse.appels.length === 0) return;                           // réponse finale
  const resultats = [];
  for (const appel of reponse.appels) resultats.push(await this.appeler(appel, …));
  demande.etapes.push({ brut: reponse.brut, resultats });            // rendu tel quel à Gemini
}
throw new ErreurAssistant('TROP_ETAPES');
```

*(extrait simplifié ; version complète dans CODE.md)*

Une erreur d'outil est rendue au modèle, qui se corrige ou l'explique. Fermer l'onglet interrompt l'appel au modèle.

L'adaptateur traduit les codes de Gemini vers notre catalogue ; le navigateur ne reçoit que le titre et le message français :

```ts
const CODES = { rate_limit_exceeded: 'LIMITE_MINUTE', quota_exceeded: 'LIMITE_JOUR', authentication: 'CONFIGURATION', … };
```

**Terminé quand** les tests passent contre un faux serveur Gemini, y compris chaque erreur. La vraie API attend l'étape 8.

### Étape 5 : page Assistant

**À faire.** Régénérer les types d'API, puis ajouter la fonctionnalité `assistant` dans l'architecture habituelle : domaine, cas d'usage, dépôt HTTP, page. Une entrée dans `pages.config.tsx` suffit pour la route, le contrôle d'accès, le menu et le titre.

| Esquisse | Contenu |
|---|---|
| `01-page-assistant.png` | Accueil : exemples, fonctions permises et verrouillées, conversations |
| `02-recapitulatif-journal.png` | Récapitulatif du journal |
| `03-confirmation.png` | Carte à confirmer |
| `04-action-faite.png` | Action exécutée |
| `05-droit-et-fonction.png` | Droit manquant et fonction non disponible |
| `06-limites-du-service.png` | Limite du jour et limite par minute, avec « Réessayer » |
| `07-telephone.png` | Vue téléphone |
| `13-gestion-conversations.png` | Boutons Renommer, Épingler, Supprimer |
| `14-renommer.png` | Nouveau nom d'une conversation |
| `15-liste-masquee.png` | Liste masquée |
| `16-liste-telephone.png` | Liste affichée sur téléphone |
| `17-questions-de-precision.png` | Questions posées à une demande vague |
| `18-reponse-apres-precision.png` | Réponse après les précisions |
| `19-hors-champ.png` | Demande hors du champ d'action |

**Terminé quand** le parcours complet marche au clavier, sur ordinateur et sur téléphone.

### Étape 6 : actions de gestion

**À faire.** Les 34 actions, en quatre livraisons (voir DEMARCHE.md), et la carte de confirmation (`ActionsService` est livré à l'étape 4). Les modules concernés exportent leurs cas d'usage.

**Pourquoi.** À la confirmation, le serveur refait la préparation et la compare à la carte affichée. On exécute donc exactement ce que l'utilisateur a lu :

```ts
const actuelle = await outil.preparer(arguments_, { utilisateur });
if (empreinte(actuelle) !== empreinte(affichee)) throw new ConflictException('Les données ont changé…');
this.audit.setAction(`${outil.libelleJournal} (assistant)`);
const resultat = await outil.executer(arguments_, { utilisateur }, version);
```

**Terminé quand** chaque action a été essayée sur la base de développement avec un modèle simulé, avec sa ligne de journal, sa notification et son refus sans droit.

### Étape 7 : éléments interactifs

**À faire.** Côté serveur, l'outil `creer_element`, `ElementsService` et ses trois routes. Côté page, le cadre isolé (`sandboxDocument.ts`), le pont (`bridge.ts`), le panneau (`ElementPanel.tsx`) et la règle `frame-src` dans `index.html`.

**Pourquoi.** Le pont est la frontière de sécurité. Il refuse tout ce qui n'est pas une des trois fonctions, et exige un clic pour ce qui sort de la lecture :

```ts
if (methode !== "preparer" && methode !== "repondre") throw new Error("Fonction inconnue.");
if (!clicked) throw new Error("Cette fonction demande un clic.");
```

`ElementsService` est livré dès l'étape 4, car le moteur de conversation l'appelle. L'outil `creer_element` n'est proposé au modèle qu'à cette étape-ci.

| Esquisse | Contenu |
|---|---|
| `08-element-tri.png` | Liste d'attestations créée par l'assistant |
| `09-element-et-carte.png` | Filtre, clic sur « Valider », carte à confirmer |
| `10-element-formulaire.png` | Formulaire de demande |
| `11-element-comparateur.png` | Comparaison des prestataires |
| `12-element-telephone.png` | Vue téléphone |

**Terminé quand** les trois éléments d'exemple marchent sur la base de développement, qu'un élément hostile ne sort pas de son cadre, et que l'aperçu et l'impression des PDF existants marchent toujours avec la règle `frame-src`.

### Étape 8 : clé Gemini, tests réels et mise en service

**À faire, dans l'ordre.**

1. Vous créez la clé dans AI Studio et la mettez vous-même dans `.devcontainer/.env` : `GEMINI_API_KEY=…` et `ASSISTANT_ACTIF=true`. Ne la collez ni dans le chat ni dans le dépôt.
2. Vérifier que la base utilisée ne contient que des données factices.
3. Premier essai : une question, un outil de lecture, une action annulée. C'est là qu'on saura si Gemini accepte nos schémas d'outils, dont les champs facultatifs (`["string", "null"]`), que sa documentation ne décrit pas.
4. Lire les limites du compte dans AI Studio et noter combien de questions elles permettent par jour, pour tous.
5. Jouer une grille d'environ 50 questions, dont 10 vagues et 10 hors du champ, avec l'outil attendu et la bonne réponse. Prévoir plusieurs jours si le quota gratuit est bas.
6. Ouvrir à deux ou trois personnes.

| Critère | Seuil proposé |
|---|---|
| Bon outil choisi | 95 % |
| Chiffre exact | 100 % |
| Action proposée sans demande | 0 |
| Donnée hors des droits | 0 |
| Élément interactif qui s'ouvre et marche du premier coup | 80 % |
| Chiffre ou nom écrit en dur dans un élément | 0 |
| Droit manquant ou fonction absente bien signalés | 95 % |
| Demande vague : question posée avant de répondre | 90 % |
| Demande claire : aucune question inutile | 90 % |
| Demande hors du champ : refusée sans réponse, même en insistant | 95 % |

**Pourquoi.** Les tests vérifient le code ; seule la grille vérifie les réponses du modèle.

**Terminé quand** les seuils sont atteints. Si `gemini-helium` ne les atteint pas, rejouer la grille avec un autre modèle gratuit.

## 6. Ce qui a été vérifié

Le code de CODE.md a été monté dans un prototype hors du dépôt, avec les modules réels.

- **Backend** : le code de l'assistant compile et le module s'assemble dans l'application complète. 30 tests passent, sur le schéma réel et contre un faux serveur Gemini : droits, limites, chaque famille d'erreurs, réponse coupée, confirmation, gestion des conversations, éléments. Les 43 tests existants des statistiques, du journal, des droits et des routes passent aussi.
- **Frontend** : compile, lint sans erreur, 100 tests passent. Le parcours a été joué dans Chrome avec une fausse API : question, confirmation, erreurs, réseau coupé, relecture et suppression d'une conversation. Renommer, épingler, chercher, afficher les conversations plus anciennes et masquer la liste ont été joués aussi, ainsi que les questions de précision et le refus hors champ.
- **Éléments interactifs**, dans Chrome avec une fausse API et des éléments écrits à la main : filtre, validation par la carte, formulaire, comparateur, élément en panne. Un élément hostile a essayé `fetch`, l'API, une image, les cookies, le stockage, la page parente, une nouvelle fenêtre, l'envoi d'un formulaire, le changement d'adresse et la confirmation d'une action : tout a été bloqué et rien n'est arrivé au serveur témoin. Une boucle sans fin a été arrêtée sans geler la page.

**Pas encore vérifié :**

- la qualité des éléments que Gemini écrira : ceux des esquisses ont été écrits à la main ;
- si Gemini reconnaît bien une demande vague ou hors du champ, et s'il accepte le schéma de `demander_precision` (une liste dans une liste) : les tests utilisent un modèle simulé ;
- les éléments dans Firefox et Safari, et les aperçus PDF existants avec la règle `frame-src` ;
- aucun appel à la vraie API Gemini : prévu à l'étape 8, avec votre clé ;
- les actions des livraisons 6b à 6d. Les 15 de la 6a ont été exécutées à l'écran le 25/12/2026 (voir DEMARCHE.md) ;
- la suite complète du backend n'a pas été rejouée.

## 7. Questions ouvertes

1. **Usage réel.** La base de développement est factice, ce qui suffit pour les essais. Avant d'utiliser de vraies données, il faudra l'offre payante ou un modèle local, et l'accord du responsable de la CEM. Je n'ai pas pu lire la loi malgache 2014-038 sur les données personnelles.

## Sources

Lues le 25/12/2026. Les adresses `ai.google.dev/gemini-api/docs` renvoient maintenant vers `aistudio.google.com/docs`.

- Gemini : [tarifs et offre gratuite](https://aistudio.google.com/docs/pricing), [limites](https://aistudio.google.com/docs/rate-limits), [appel d'outils](https://aistudio.google.com/docs/function-calling), [erreurs](https://aistudio.google.com/docs/api-errors), [conditions](https://aistudio.google.com/docs/terms), [pays autorisés](https://aistudio.google.com/docs/available-regions), [`gemini-helium`](https://aistudio.google.com/docs/models/gemini-helium)
- SDK `@google/genai` 3.12.0 : README et types du paquet installé
