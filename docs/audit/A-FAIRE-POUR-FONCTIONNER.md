# Ce qu'il faut faire pour que l'application fonctionne

Audit du 26/12/2026, branches `develop` (backend `5ed2414`, frontend `d372e84`). L'assistant est exclu.
Cette liste laisse de côté les améliorations et les optimisations. Le détail de chaque point est dans [AUDIT-DEVELOP.md](AUDIT-DEVELOP.md), sous le même numéro.

## 1. À corriger en premier : l'application casse

**État au 26/12/2026 : SUP-1, SUP-2, TRA-1 et DRO-1 sont corrigés dans `develop`.** Règle retenue pour SUP-1 : une donnée en demande de suppression reste masquée et inutilisable, sauf dans l'examen des demandes ; l'agent s'affiche sans sa structure.

| Ordre | N° | Ce qui se passe | Ce qu'il faut faire |
|---|---|---|---|
| 1 | SUP-1 | Dès qu'une demande de suppression d'**agence** ou de **direction** attend une décision, la page Agents affiche une erreur pour tout le monde si un agent y est rattaché. La création d'attestation échoue aussi pour ces agents. | Lire la structure de l'agent même quand elle est en attente de suppression. |
| 2 | SUP-2 | Approuver la suppression d'une agence ou d'une direction qui a des agents actifs échoue avec « Une erreur interne est survenue ». | Refuser la demande dès sa création, en nommant les agents à déplacer (comme pour les lieux). |
| 3 | TRA-1 | Une installation neuve du frontend échoue : `npm ci` et `npm install` s'arrêtent sur un conflit de versions. | Aligner TypeScript et `openapi-typescript`. |
| 4 | DRO-1 | Le dernier administrateur peut retirer son propre rôle ou se désactiver. Plus personne ne gère les droits, et seule une requête SQL permet d'en sortir. | Refuser l'action si elle ne laisse aucun administrateur actif. |

**Depuis le 27/12/2026**, la règle de DRO-1 est remplacée par le super admin principal, qui ne peut être ni retiré ni désactivé. DRO-2 est corrigé côté serveur : seul un super admin donne des droits. Mise en service et secours : [Super administrateur](../feat/super-admin/README.md).

## 2. À corriger avant de confier l'application à de vrais utilisateurs

| Ordre | N° | Ce qui se passe | Ce qu'il faut faire |
|---|---|---|---|
| 5 | DRO-2 | Une personne qui peut seulement inviter, ou seulement gérer les groupes, peut se donner tous les droits. | Interdire d'attribuer un rôle dont on ne possède pas les permissions. |
| 6 | DRO-3 | Annuler une invitation expirée supprime le compte d'une personne qui s'en sert déjà. | **Corrigé.** L'invitation devient « acceptée » dès que la personne a choisi son mot de passe, ou à sa première connexion, même expirée. Elle ne peut alors plus être renvoyée ni annulée. |
| 7 | ATT-1 | Une attestation peut être validée alors que son contenu a changé depuis l'affichage. | Vérifier la version à la validation et au refus. |
| 8 | ATT-2 | Vider le service d'une attestation affiche « Attestation modifiée », mais rien ne change. | Enregistrer la valeur vide. |
| 9 | AGE-1 | Choisir « Retraité » dans la modification d'un agent échoue toujours. | Retirer ce choix, ou appeler la mise à la retraite. |
| 10 | AGE-2 | Un agent peut être rangé en « Agence » avec une direction, ou garder le service d'une autre direction. | Contrôler la cohérence côté serveur. |
| 11 | FAM-1 | On peut ajouter un enfant à un agent supprimé. Il apparaît ensuite dans les bénéficiaires. | Refuser l'ajout si l'agent est supprimé ou en attente. |
| 12 | REF-1 | Un nom fait uniquement d'espaces est accepté (agent, prestataire, agence, catégorie d'agent). | Retirer les espaces, puis exiger un texte. |

## 3. À faire avant la mise en ligne

| Ordre | N° | Ce qu'il faut faire |
|---|---|---|
| 13 | AUT-1 | Imposer une règle de mot de passe dans Keycloak : un mot de passe de 2 caractères est accepté aujourd'hui. |
| 14 | AUT-2 | Remplacer le compte administrateur Keycloak par défaut. |
| 15 | TRA-2 | Rendre obligatoire le cookie sécurisé (HTTPS) en production. |
| 16 | TRA-3 | Mettre à jour les dépendances qui ont des failles connues. |
| 17 | TRA-4 | Compléter le README : Keycloak, `seed:securite`, SMTP. Sans ces étapes, personne ne peut se connecter. |
| 18 | AUT-3 | Prévoir une procédure quand Keycloak est réinstallé : l'administrateur existant n'est plus reconnu. |

## 4. Décisions à prendre (aucune correction possible avant)

1. **Prestataire dont la convention a expiré** (ATT-3) : une attestation est acceptée. Faut-il la refuser ?
2. **Enfants et conjoints de retraités** (E30) : restent-ils couverts ?
3. **Âge limite des enfants, nombre de conjoints** (FAM-2) : aucune limite aujourd'hui.
4. **Date d'utilisation** (ATT-4) : une date future, après l'expiration, est acceptée. Est-ce voulu ?
