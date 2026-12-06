# Audit global — Authentification Keycloak, BFF et RBAC

**Date :** 6 décembre 2026
**Branche :** `feat/authentification`
**Commit de base :** `2aefc73`
**Portée :** les 7 commits thématiques de l'authentification
**Statut :** travail commité localement, non poussé

---

## 1. Objet

Cette fiche consolide les six audits détaillés et vérifie la cohérence de l'ensemble :

- le découpage en commits est-il lisible et sans dépendance cassée ?
- les exigences de sécurité validées sont-elles couvertes ?
- les modules métier hors périmètre sont-ils restés intacts ?
- quelles sont les dettes et les prochaines étapes ?

Les détails d'implémentation se trouvent dans :

- `01-migration-cause-suppression.md`
- `02-schema-rbac.md`
- `03-bff-keycloak.md`
- `04-rbac-invitations.md`
- `05-utilisateurs.md`
- `06-theme-keycloakify.md`

---

## 2. Découpage réalisé

| # | Commit | Contenu principal | Fiche |
|---|---|---|---|
| 1 | `fix(prisma): restaurer la migration de cause de suppression` | Migration `cause_suppression` et alignement des modèles. | 01 |
| 2 | `feat(securite): ajouter le schéma RBAC et la refonte utilisateur` | Schéma `securite`, modèles RBAC, refonte `Utilisateur`, migration. | 02 |
| 3 | `feat(auth): ajouter le BFF Keycloak et les sessions` | OIDC, sessions, cookies, CSRF, guards, catalogue de permissions. | 03 |
| 4 | `feat(securite): exposer les rôles, groupes et invitations` | API RBAC, seed, script Keycloak. | 04 |
| 5 | `feat(utilisateurs): orchestrer les comptes et l'invitation` | Orchestration Keycloak/PostgreSQL, invitation, désactivation. | 05 |
| 6 | `feat(theme): ajouter le thème Keycloakify CEM` | Thème `cem` autonome, logo, CSS, page `Info`. | 06 |
| 7 | `docs(auth): consolider l'audit de l'authentification` | Audit global et index des fiches. | 07 |

**Principe :** chaque commit est thématique, compilable indépendamment autant que possible, et embarque sa propre fiche d'audit. Le commit 1 isole une restauration Prisma sans lien avec l'authentification.

---

## 3. Couverture des exigences

| Exigence | Mise en œuvre | Statut |
|---|---|---|
| Keycloak gère identités, mots de passe et sessions | Realm `cem`, clients BFF/admin, actions natives. | **Conforme** |
| Aucun mot de passe en PostgreSQL | Colonnes `username`/`mdp` supprimées ; aucun champ de mot de passe. | **Conforme** |
| Authorization Code + PKCE S256 uniquement | Client BFF standard flow, PKCE S256, pas d'Implicit, pas de Direct Access Grants. | **Conforme** |
| `state`, `nonce`, `code_verifier` | Transaction chiffrée JWE, validation au callback. | **Conforme** |
| BFF confidentiel, jetons côté serveur | Cookie opaque HttpOnly, jetons chiffrés AES-256-GCM. | **Conforme** |
| Protection CSRF | Jeton chiffré, en-tête `X-CSRF-Token`, comparaison en temps constant. | **Conforme** |
| Rôles/permissions contrôlés par le backend | Catalogue de 52 permissions, rôles, groupes, `PermissionsGuard`. | **Conforme** |
| Schémas `acte` et `facturation` exclus | Aucune permission pour ces schémas. | **Conforme** |
| Groupes métier PostgreSQL | Types `POSTE`, `SERVICE`, `DIRECTION`, `AGENCE`, `AUTRE`, sans synchronisation Keycloak. | **Conforme** |
| Inscription sur invitation uniquement | `execute-actions-email` + `VERIFY_EMAIL`, `UPDATE_PROFILE`, `UPDATE_PASSWORD`. | **Conforme** |
| Thème Keycloakify indépendant | Projet `keycloak-theme/` autonome, sans dépendance NestJS. | **Conforme** |
| Identité visuelle CEM | Panneau slate/rouge, logo officiel, textes français. | **Conforme** |
| Modules métier non modifiés | `facturation`, `regles-prise-en-charge`, `plafond` inchangés. | **Conforme** |
| Frontend non modifié | `fm-cem-fd` intact, encore sur l'authentification factice. | **Partiel (attendu)** |

---

## 4. Vérifications globales

### 4.1 Qualité

- `npm run build` : **succès**.
- `npm run lint` : **aucun warning dans `auth`, `securite`, `utilisateur`** ; warnings préexistants hors périmètre.
- `npx vitest run src/modules/utilisateur/utilisateur.service.spec.ts` : **5 tests passés**.
- `node ./node_modules/prisma/build/index.js validate` : **schéma valide**.
- `git diff --check` : **aucune erreur d'espacement**.
- `sh -n scripts/keycloak-setup.sh` : **syntaxe valide**.
- Scan de secrets sur `scripts/`, `src/modules/auth/`, `src/modules/securite/`, `keycloak-theme/src/` : **aucun secret en clair**.

### 4.2 Parcours fonctionnels

- Flux BFF complet :
  1. redirection vers Keycloak ;
  2. callback et création de session ;
  3. `/auth/me` avec 52 permissions ;
  4. `/auth/csrf` ;
  5. rafraîchissement refusé sans CSRF (`403`) et accepté avec (`200`) ;
  6. `/utilisateurs` accessible (`200`) ;
  7. déconnexion puis `/auth/me` (`401`).
- Parcours d'invitation complet :
  1. création de l'utilisateur et de l'identité Keycloak ;
  2. e-mail d'actions reçu dans Mailpit ;
  3. action token → profil → mot de passe ;
  4. connexion BFF de l'utilisateur invité.
- Thème vérifié avec Puppeteer : desktop, mobile, erreur, action token, profil, mot de passe, page finale.

### 4.3 Environnement

- Keycloak 26.8.2, realm `cem`, thème `cem`, locale `fr`.
- JAR déployé : SHA-256 identique au build local.
- PostgreSQL : schéma `securite` migré, 52 permissions, 1 rôle `ADMIN`, 1 utilisateur `admin@cem.local`.
- Aucun compte de test résiduel.

---

## 5. Points de vigilance transverses

1. **Deux modèles d'autorisation coexistent** : le RBAC pour les nouvelles routes, le contrôle historique pour `facturation`, `regles-prise-en-charge` et `plafond`. La migration de ces modules est planifiée mais non réalisée.
2. **Champ `Utilisateur.role` conservé** : il est dérivé des rôles RBAC et reste consommé par le module facturation. Sa suppression dépend de la migration de ce module.
3. **Bootstrap administrateur** : `SECURITE_ADMIN_PASSWORD` est une exception au parcours d'invitation. À réserver au développement ou à encadrer explicitement.
4. **Tests automatisés incomplets** : le service utilisateurs est couvert (5 tests), mais les guards, `AuthService`, `SessionService`, `InvitationsService` et le flux OIDC n'ont pas encore de tests dédiés.
5. **Exploitation** : Keycloak tourne en `start-dev`, sans TLS, avec Mailpit. La configuration de production reste à faire.
6. **Frontend non branché** : `fm-cem-fd` utilise toujours son authentification factice ; le BFF est prêt mais non consommé.

---

## 6. Améliorations prioritaires

| Priorité | Amélioration |
|---|---|
| **P0** | Brancher le frontend sur le BFF et retirer l'authentification factice. |
| **P1** | Écrire les tests unitaires des guards/services auth et un e2e du flux OIDC. |
| **P1** | Encadrer ou supprimer le bootstrap administrateur par mot de passe. |
| **P1** | Migrer progressivement les modules métier vers le RBAC. |
| **P1** | Durcir Keycloak pour la production : TLS, base dédiée, SMTP réel, brute-force detection, MFA admin. |
| **P2** | Ajouter un audit trail des changements RBAC et des connexions. |
| **P2** | Ajouter un job de nettoyage des sessions et invitations expirées. |
| **P2** | Prévoir la rotation de `SESSION_ENCRYPTION_KEY` et des secrets clients. |
| **P3** | Paginer les listes, restreindre Swagger, rendre CORS configurable. |

---

## 7. Conclusion

Les sept commits forment un ensemble cohérent : le schéma prépare le RBAC, le BFF assure la confidentialité des jetons, les API exposent l'administration, le module utilisateurs orchestre Keycloak et PostgreSQL, et le thème livre une expérience conforme à l'identité CEM.

L'architecture répond aux exigences validées et les contrôles essentiels ont été vérifiés de bout en bout. Les réserves sont connues et documentées : frontend non branché, modules métier non migrés, tests automatisés à compléter et bootstrap administrateur à encadrer. Aucune de ces réserves ne remet en cause l'architecture retenue.
