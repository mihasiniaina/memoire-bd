# Audit — Restauration de la migration « cause de suppression »

**Commit associé :** `fix(prisma): restaurer la migration de cause de suppression`
**Date :** 5 décembre 2026
**Périmètre :** schéma Prisma et migration `20261201083329_add_suppresion_cause`
**Statut :** prêt à être commité

---

## 1. Objectif

Réaligner le schéma Prisma avec une migration de suppression logique qui existait dans l'historique Git mais avait disparu de l'arborescence de travail. Sans ce fichier, la base de développement et le schéma ne pouvaient pas être considérés comme reproductibles.

La migration ajoute une **cause de suppression** facultative aux entités qui possèdent déjà un statut de suppression logique (`suppressionStatut`). Elle permet de conserver le motif métier d'une suppression sans supprimer physiquement la ligne.

---

## 2. Tâches réalisées

- Restauration du fichier `prisma/migrations/20261201083329_add_suppresion_cause/migration.sql` depuis le commit `13357bb`.
- Ajout du champ `causeSuppression String?` mappé sur `cause_suppression` dans les modèles concernés :
  - `Personne`
  - `Agent`, `CategorieAgent`
  - `Direction`, `Service`
  - `FamilleAgent`, `Conjoint`, `Enfant`
  - `StructureOrganisationnelle`, `Agence`
  - `Attestation`
  - `Beneficiaire`
  - `Prestataire`, `Lieu`, `CategoriePrestataire`
- Application de la migration à la base de développement.
- Vérification de la cohérence du schéma Prisma.

Le nom de fichier `add_suppresion_cause` conserve la faute d'orthographe d'origine : le renommer aurait cassé la correspondance avec l'historique des migrations déjà appliquées.

---

## 3. Méthode et choix techniques

- La migration est écrite en SQL et ajoute des colonnes `TEXT` **nullables**. Les lignes existantes ne sont donc pas impactées et aucune valeur par défaut n'est nécessaire.
- Le champ Prisma est optionnel (`String?`) et mappé explicitement en snake_case, conformément aux conventions du projet.
- Les modèles sont répartis dans plusieurs fichiers Prisma (schémas `identifiant`, `personnel`, `pec`) ; chaque fichier concerné a été aligné sur la migration.
- La migration a été appliquée avec l'outil Prisma du projet, puis le client a été régénéré lors des builds suivants.

---

## 4. Fichiers concernés

| Fichier | Nature |
|---|---|
| `prisma/migrations/20261201083329_add_suppresion_cause/migration.sql` | Migration restaurée. |
| `prisma/models/identifiant/personne.prisma` | `causeSuppression` sur `Personne`. |
| `prisma/models/personnel/agent.prisma` | `causeSuppression` sur `Agent` et `CategorieAgent`. |
| `prisma/models/personnel/direction.prisma` | `causeSuppression` sur `Direction` et `Service`. |
| `prisma/models/personnel/famille.agent.prisma` | `causeSuppression` sur `FamilleAgent`, `Conjoint` et `Enfant`. |
| `prisma/models/personnel/structure.organisationnelle.prisma` | `causeSuppression` sur `StructureOrganisationnelle` et `Agence`. |
| `prisma/models/pris_en_charge/attestation.prisma` | `causeSuppression` sur `Attestation`. |
| `prisma/models/pris_en_charge/beneficiaire.prisma` | `causeSuppression` sur `Beneficiaire`. |
| `prisma/models/pris_en_charge/prestataire.prisma` | `causeSuppression` sur `Prestataire`, `Lieu` et `CategoriePrestataire`. |

---

## 5. Vérifications

- `node ./node_modules/prisma/build/index.js validate` : **schéma valide**.
- Migration appliquée sans erreur à la base de développement.
- `git diff --check` : **aucune erreur d'espacement**.
- Aucun module métier (`facturation`, `regles-prise-en-charge`, `plafond`) modifié.

---

## 6. Améliorations possibles

1. **Exposer la cause dans les API de suppression** : aujourd'hui le champ existe en base mais les DTO de suppression ne le documentent pas nécessairement.
2. **Tracer l'auteur de la suppression** : ajouter `supprimeParId` et `supprimeLe` pour compléter la cause.
3. **Ajouter des tests de non-régression** sur la conservation de la cause lors des suppressions/restaurations.
4. **Documenter la convention de nommage** : la faute historique `suppresion` doit être expliquée dans le README Prisma pour éviter une future correction accidentelle.
5. **Prévoir un backfill** si des causes de suppression doivent être importées depuis un système existant.

---

## 7. Conclusion

Cette restauration remet le schéma dans un état cohérent et reproductible. Elle est isolée dans un commit dédié car elle ne dépend pas de l'authentification et concerne uniquement la suppression logique des entités métier.
