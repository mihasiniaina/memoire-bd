# Audit des tâches restantes — traçabilité Prisma

## Contexte

Le commit `798c083` a introduit des champs de traçabilité dans les schémas
Prisma ainsi que quatre migrations SQL. À la demande du propriétaire, les
modifications applicatives et le seed de ce commit sont annulés dans le
worktree; seuls les changements de schéma Prisma et les migrations sont
conservés. L’index [README.md](README.md) n’est pas modifié.

Cette étape prépare donc le modèle de données, mais **ne rend pas encore
l’application compatible avec ce modèle**. Les tâches ci-dessous restent à
réaliser avant de déployer le code ou les migrations en production.

## État conservé

- Champs `createdBy` et `updatedBy`, relations Prisma et index sur les modèles
  retenus.
- Champs d’auteur auto-référencés et nullable dans `Utilisateur`.
- Renommage Prisma de `Invitation.creeeParId` en `createdBy`, tout en gardant
  le nom SQL `creee_par_id`.
- Quatre migrations : création de `SYSTEME`, ajout des colonnes et FK,
  reprise/validation des données, puis contraintes `NOT NULL`.
- Les changements HTTP, NestJS, services, repositories, extension Prisma et
  seed du commit sont annulés ou retirés. Ils ne doivent pas être considérés
  comme implémentés dans le code courant.

## Tâches restantes avant déploiement

| Priorité | Tâche à réaliser                                                                                                                                                                         | Pourquoi / résultat attendu                                                                                                                                                                                                                                  |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| P0       | Confirmer la liste des modèles retenus et exclus, et faire valider les noms de colonnes et relations.                                                                                    | Éviter de figer dans la base une convention ou un périmètre non validé. Vérifier en particulier le maintien de `creee_par_id` pour Invitation et les associations exclues.                                                                                   |
| P0       | Comparer les migrations avec une copie réelle de la base. Vérifier la version PostgreSQL (11+), les schémas, les tables et le nom exact `invitations_creee_par_id_fkey`.                 | Les migrations ont été écrites manuellement après l’échec `P1000`; elles n’ont pas été appliquées ni testées sur la base.                                                                                                                                    |
| P0       | Confirmer que `utilisateur.id = 0` est disponible, prendre une sauvegarde et tester une restauration.                                                                                    | La migration réserve cet ID à `SYSTEME`; une collision fait échouer la migration. Toute opération de schéma doit être testée avec un plan de retour arrière.                                                                                                 |
| P0       | Évaluer les verrous, scans et temps d’exécution des migrations sur une copie de volume comparable.                                                                                       | Les index sont créés sans `CONCURRENTLY`; la validation des FK et les changements `NOT NULL` peuvent scanner les tables et affecter la disponibilité. Prévoir une fenêtre de maintenance ou une stratégie adaptée si nécessaire.                             |
| P1       | Exécuter `prisma validate` puis `prisma generate` après les modifications de schéma.                                                                                                     | Valider le schéma et produire le client correspondant; le client généré précédemment ne représente pas nécessairement les nouveaux champs.                                                                                                                   |
| P1       | Réadapter le code applicatif aux nouveaux types Prisma avant de compiler.                                                                                                                | Le code conservé utilise encore certains anciens accès Prisma, notamment `Invitation.creeeParId`, alors que le champ Prisma est maintenant `createdBy`. Garder si besoin le nom `creeeParId` dans la réponse API sans le conserver comme nom interne Prisma. |
| P1       | Réimplémenter la propagation de l’utilisateur courant (par exemple `AsyncLocalStorage` + guard de session) et une extension/hook d’audit compatible avec le hook de suppression logique. | Sans cette étape, les colonnes seront alimentées par les défauts de base (`SYSTEME`) mais ne traceront pas l’utilisateur réel. Ne pas écraser le comportement de suppression existant.                                                                       |
| P1       | Couvrir les écritures imbriquées des modèles audités, les `createMany`/`upsert`, les scripts et les batchs.                                                                              | Un hook sur l’opération racine Prisma ne couvre pas automatiquement tous les nested writes. Les opérations sans contexte doivent utiliser `SYSTEME`; les appels SQL bruts nécessitent une stratégie explicite.                                               |
| P1       | Mettre à jour ou recréer le seed idempotent de `SYSTEME`.                                                                                                                                | Dans cette étape, la modification du seed a été annulée; la création de `SYSTEME` ne dépend donc que de la première migration. Le seed applicatif doit rester cohérent pour les environnements hors migration initiale.                                      |
| P1       | Ajouter des tests ciblés d’extension, de contexte, des écritures imbriquées et du contrat API Invitation.                                                                                | Les tests d’audit ajoutés par le commit ont été retirés avec l’intégration applicative; ils devront être réintroduits avec cette implémentation.                                                                                                             |
| P1       | Exécuter les migrations dans l’ordre avec les identifiants PostgreSQL corrects, puis vérifier leur état.                                                                                 | `prisma migrate dev --create-only` avait échoué localement en `P1000`; aucune migration de ce lot n’est connue comme appliquée. En production, utiliser le processus de déploiement approuvé et ne pas utiliser `db push` ou `migrate reset`.                |
| P1       | Exécuter build, tests, lint et contrôle des valeurs NULL/FK après intégration du code et migration.                                                                                      | Confirmer ensemble le client généré, l’application, les contraintes SQL et l’absence de lignes sans auteur.                                                                                                                                                  |

## Séquence proposée

1. Valider le périmètre des schémas et effectuer la revue SQL avec le DBA.
2. Tester les quatre migrations sur une copie sauvegardée et mesurer leur
   impact; corriger les migrations avant toute application réelle si nécessaire.
3. Régénérer le client Prisma et adapter les usages applicatifs au nouveau
   champ interne `Invitation.createdBy`.
4. Réimplémenter le contexte d’utilisateur et l’enrichissement des écritures,
   en conservant le soft delete et en couvrant les chemins imbriqués.
5. Ajouter les tests, puis exécuter build/type-check/lint/tests.
6. Déployer d’abord sur un environnement de validation; appliquer les
   migrations avec le mécanisme de déploiement Prisma approuvé et contrôler les
   données avant le déploiement applicatif en production.

## Requête de contrôle après migration

Exécuter une vérification d’absence de NULL sur les tables retenues. Exemple
pour quelques tables; compléter la liste selon les schémas déployés :

```sql
SELECT 'identifiant.personnes' AS table_name, COUNT(*) AS rows_with_null_audit
FROM "identifiant"."personnes"
WHERE created_by IS NULL OR updated_by IS NULL
UNION ALL
SELECT 'personnel.agents', COUNT(*)
FROM "personnel"."agents"
WHERE created_by IS NULL OR updated_by IS NULL
UNION ALL
SELECT 'securite.invitations', COUNT(*)
FROM "securite"."invitations"
WHERE creee_par_id IS NULL OR updated_by IS NULL;
```

Le résultat attendu est `0` pour chaque table vérifiée. Vérifier également
l’intégrité référentielle de tous les auteurs vers
`utilisateur.utilisateur(id)`.
