# 05 — Tests restants à faire (deux utilisateurs)

Ces tests demandent **deux sessions ouvertes en même temps**, avec deux comptes différents. Ouvrez-les dans deux navigateurs distincts, ou dans une fenêtre normale et une fenêtre de navigation privée.

## Préparation

| Compte | Rôle | Remarque |
|---|---|---|
| Administrateur (`randrewsravalo@gmail.com`) | ADMIN | Session A |
| Diary (`richartsmihasiniana@gmail.com`) | ADMIN | Session B. Lors de ma tentative de connexion automatique, Keycloak a renvoyé la page de connexion au lieu de valider : vérifiez que le mot de passe est correct et qu'aucune action n'est demandée à la première connexion (changement de mot de passe, vérification de l'e-mail). |
| QA Jetable (`richartsmihasiniana+qa@gmail.com`) | aucun, **désactivé** | Pour le test T3. Il faut d'abord lui donner un mot de passe dans la console Keycloak (`http://localhost:8080/admin` → realm `cem` → Users → Credentials → Set password, avec « Temporary » désactivé), puis le réactiver dans « Utilisateurs et droits ». |

## T1 — Vérification à quatre yeux (demandes de suppression)

1. Session A : Référentiels → sélectionner le lieu « ZQA5933 » (id 19) → Supprimer → saisir un motif → envoyer.
2. Session A : Demandes de suppression → vérifier que « Approuver » n'est **pas** proposé (c'est sa propre demande).
3. Session B : Demandes de suppression → la demande apparaît-elle sans recharger la page ?
4. Session B : Examiner → **Approuver** → vérifier que le lieu 19 disparaît des Référentiels dans les deux sessions.
5. Recommencer avec une demande sur « Antananarivo » (lieu 9, utilisé par 4 prestataires). L'approbation doit être **bloquée** avec un message clair, et non une erreur 500 (voir D19 et D21).
6. Recommencer avec un **Rejet** par la session B : le statut passe à « Rejetée », et le motif du rejet est visible dans la session A.
7. Pendant que la session B a la demande ouverte, la session A l'**annule**. Puis la session B clique sur Approuver : il faut un message « demande déjà traitée », pas une erreur 500.

Résultat attendu dans le journal : les actions « Demande de suppression », « Suppression définitive » ou « Suppression refusée », chacune avec le bon auteur.

## T2 — Notifications en temps réel (SSE)

1. Les deux sessions sont ouvertes, le panneau des notifications est fermé.
2. Session A : créer une PEC, la valider, modifier un agent, créer un lieu.
3. Session B : vérifier que le **compteur de la cloche augmente sans recharger** la page, et mesurer le délai (relais toutes les 3 s).
4. Session B : ouvrir le panneau → les notifications passent à « lues » ; le filtre « Non lues » est vide.
5. Session A : vérifier qu'elle ne reçoit **pas** ses propres notifications.
6. Couper RabbitMQ (`docker stop memoire-bd_devcontainer-rabbitmq-1`), faire une action en A, relancer RabbitMQ. La notification arrive-t-elle ensuite ? Le flux SSE se reconnecte-t-il ?
7. Laisser la session B inactive plus de 30 minutes : le flux SSE doit se fermer proprement, et l'interface doit le signaler (voir S6).

## T3 — Refus pour un utilisateur sans droits (403)

1. Réactiver QA Jetable et lui donner un rôle limité (par exemple un rôle avec `agents.lire` seulement).
2. Se connecter avec QA Jetable :
   - Le menu masque-t-il les pages interdites (Utilisateurs et droits, Journal, Demandes de suppression) ?
   - L'accès direct par URL (`/utilisateurs-et-droits`, `/journal`) affiche-t-il une page « accès refusé » plutôt qu'une page vide ou une erreur ?
   - Les boutons « Nouvel agent », « Modifier » et « Supprimer » sont-ils masqués ou désactivés ?
3. Depuis cette session, appeler directement l'API (console du navigateur) : `POST /locations`, `PATCH /attestations/{id}/approval`, `GET /journal` → **403** attendu, avec un message en français.
4. Session A : retirer le rôle de QA Jetable **pendant que** sa session est ouverte. Ses droits sont-ils retirés immédiatement, ou seulement à la reconnexion ?
5. Session A : **désactiver** QA Jetable pendant que sa session est ouverte. Sa session est-elle coupée (401) à la requête suivante ?

## T4 — Modifications concurrentes dans l'interface

1. Les deux sessions ouvrent la même fiche (par exemple le prestataire 31 « Clinique QA5933 ») en modification.
2. A enregistre, puis B enregistre avec une autre valeur → les modifications de A sont-elles écrasées sans avertissement ? (C3 le confirme déjà côté API.)
3. A valide une PEC pendant que B la refuse → vérifier ce que voit chaque session (C1).

## T5 — Autres points non couverts

- La vraie impression d'une attestation et du journal (boîte de dialogue du navigateur, mise en page imprimée).
- Un audit de contraste avec axe DevTools ou Lighthouse (les badges « Retraité », « Agence » et les boutons désactivés).
- L'envoi des invitations par e-mail une fois l'envoi d'e-mails (SMTP) de Keycloak corrigé (U2). Il faudra ensuite tester la réception, le lien d'activation, l'expiration après 7 jours et le renvoi.
- Le comportement avec un volume réaliste (plusieurs milliers d'agents ou de PEC) : chargement des listes (P2) et PDF du journal (J1).
