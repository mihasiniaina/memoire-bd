# Audit — Thème Keycloakify CEM

**Commit associé :** `feat(theme): ajouter le thème Keycloakify CEM`
**Date :** 6 décembre 2026
**Périmètre :** `keycloak-theme/`
**Statut :** prêt à être commité

---

## 1. Objectif

Fournir à Keycloak un thème de connexion à l'identité visuelle de la Caisse d'Épargne Madagascar, couvrant :

- la connexion et les erreurs d'authentification ;
- la définition du profil et du mot de passe lors d'une invitation ;
- la vérification d'adresse e-mail ;
- les pages d'information et de fin de parcours d'action.

Le thème est un **projet autonome** : il ne dépend pas du backend NestJS et ne partage avec lui que le logo et la charte graphique. Le frontend `fm-cem-fd` n'a pas été modifié.

---

## 2. Tâches réalisées

### 2.1 Projet Keycloakify

- Projet cloné dans `keycloak-theme/`, historique Git du starter supprimé.
- Dépendances installées et `package-lock.json` conservé.
- Métadonnées personnalisées :
  - nom `keycloak-theme-cem` ;
  - version `1.0.0` ;
  - description en français ;
  - `private: true`, licence `UNLICENSED` ;
  - mots-clés `keycloak`, `keycloakify`, `cem`, `frais-medicaux`.
- Fichiers inutiles du starter retirés : `yarn.lock`, `.github/`, `LICENSE`.
- README réécrit : prérequis, développement, construction des JAR, déploiement, activation du realm.
- Configuration Vite :
  - `themeName: "cem"` ;
  - `themeVersion: "1.0.0"` ;
  - `artifactId: "keycloak-theme-cem"` ;
  - `groupId: "mg.cem.frais-medicaux"` ;
  - `accountThemeImplementation: "none"`.

### 2.2 Identité visuelle

- Logo officiel Caisse d'Épargne placé dans `public/img/logo-cem.png` (1600 × 589 px), redimensionné pour rester net et léger.
- Favicon `public/favicon-32x32.png` (64 × 64 px).
- Panneau de marque à gauche :
  - fond slate avec accents rouge CEM ;
  - logo dans une carte blanche ;
  - surtitre « Caisse d'Épargne Madagascar » ;
  - titre « Espace Frais Médicaux » ;
  - texte de présentation ;
  - liste de bénéfices (demandes centralisées, suivi des remboursements, accès sécurisé).
- Formulaire à droite dans une carte blanche, avec hiérarchie typographique claire.
- Décor de fond discret : dégradés radiaux rouges et slate.
- Responsive : passage en colonne unique sur mobile, panneau de marque compacté.
- Accessibilité de base : contrastes, focus visibles, `aria-hidden` sur les décorations, labels associés aux champs.

### 2.3 Structure technique

- `Template.tsx` personnalisé :
  - `doUseDefaultCss={false}` pour maîtriser l'intégralité du rendu ;
  - titre de document basé sur `realm.displayName` ;
  - classes `cem-html` / `cem-body` appliquées au document ;
  - sous-titres contextuels selon `pageId` ;
  - affichage des messages, champs requis et liens sociaux ;
  - langue courante et sélecteur de langue.
- `KcPage.tsx` :
  - `DefaultPage` pour toutes les pages standard ;
  - `Info` personnalisée pour `info.ftl` ;
  - `UserProfileFormFields` chargé en lazy ;
  - confirmation du mot de passe activée (`doMakeUserConfirmPassword = true`).
- `pages/Info.tsx` :
  - évite la duplication du titre « Suivez les instructions suivantes » ;
  - affiche le titre depuis `messageHeader` ou le résumé ;
  - concatène les actions requises ;
  - conserve les liens de retour ou de poursuite d'action.
- `styles.css` organisé par sections : layout, panneau de marque, formulaire, sélecteur de langue, contrôles, boutons, liens/alertes/info, providers, responsive.
- Focus des champs en **bleu ardoise**, distinct du rouge utilisé pour les erreurs.
- Astérisque des champs requis remis en ligne avec le label.
- `i18n.ts` et `KcContext.ts` alignés sur les types Keycloakify.

### 2.4 Construction et déploiement

- `npm run build-keycloak-theme` génère :
  - `keycloak-theme-for-kc-22-to-25.jar` ;
  - `keycloak-theme-for-kc-all-other-versions.jar` (utilisé pour Keycloak 26).
- JAR déployé dans `keycloak-dev:/opt/keycloak/providers/keycloak-theme-cem.jar`.
- Keycloak redémarré et vérifié `healthy`.
- Realm `cem` configuré :
  - `loginTheme=cem` ;
  - `internationalizationEnabled=true` ;
  - `supportedLocales=["fr"]` ;
  - `defaultLocale=fr` ;
  - `displayName="Caisse d'Épargne - Frais médicaux"`.
- Le script `scripts/keycloak-setup.sh` reproduit cette configuration.
- Vérification d'intégrité : SHA-256 du JAR déployé identique au build local.

---

## 3. Méthode et choix techniques

- **Keycloakify** : le thème est écrit en React/TypeScript et compilé en JAR par Keycloakify. Cela permet de réutiliser les composants et types officiels des pages Keycloak sans réimplémenter les formulaires.
- **CSS entièrement personnalisé** : `doUseDefaultCss={false}` évite les conflits entre le thème Keycloak par défaut et la charte CEM. Le prix à payer est de devoir styler chaque famille de pages.
- **Page `Info` dédiée** : les pages d'action Keycloak réutilisent `info.ftl` ; la version par défaut affiche le même texte deux fois. La page personnalisée corrige ce défaut sans dupliquer tout le template.
- **Logo officiel** : le fichier fourni est conservé en haute résolution et contraint en CSS, ce qui garantit un rendu net sur écran haute densité.
- **Thème indépendant** : aucun import NestJS, aucun couplage au backend. Le thème peut être versionné et déployé séparément.
- **Vérification visuelle réelle** : le rendu Keycloakify étant côté client, un simple `fetch` ne permet pas de voir le formulaire. Puppeteer a été utilisé pour se connecter et parcourir les pages.
- **Locale unique** : le realm est configuré en français uniquement, ce qui simplifie les textes et évite les mélanges de langue.

---

## 4. Fichiers concernés

| Fichier | Nature |
|---|---|
| `keycloak-theme/package.json` | Métadonnées et scripts. |
| `keycloak-theme/package-lock.json` | Verrouillage des dépendances. |
| `keycloak-theme/vite.config.ts` | Configuration Keycloakify/Vite. |
| `keycloak-theme/src/login/Template.tsx` | Template principal. |
| `keycloak-theme/src/login/KcPage.tsx` | Routage des pages et page `Info`. |
| `keycloak-theme/src/login/pages/Info.tsx` | Page d'information personnalisée. |
| `keycloak-theme/src/login/styles.css` | Charte graphique complète. |
| `keycloak-theme/src/login/i18n.ts` | Internationalisation. |
| `keycloak-theme/src/login/KcContext.ts` | Types de contexte. |
| `keycloak-theme/public/img/logo-cem.png` | Logo officiel. |
| `keycloak-theme/public/favicon-32x32.png` | Favicon. |
| `keycloak-theme/README.md` | Documentation du thème. |
| `keycloak-theme/.gitignore` | Exclusion de `node_modules`, `dist`, `dist_keycloak`. |

---

## 5. Vérifications

- `npm run build-keycloak-theme` : **succès**, deux JAR produits.
- Déploiement : JAR copié, Keycloak redémarré, état `healthy`.
- SHA-256 du JAR déployé : **identique** au build local.
- Vérification Puppeteer :
  - connexion desktop ;
  - connexion mobile ;
  - état d'erreur (identifiants invalides) ;
  - page d'action token (invitation) ;
  - mise à jour du profil ;
  - changement de mot de passe ;
  - page finale de succès.
- Parcours d'invitation complet retesté avec le thème : action token → profil → mot de passe → connexion BFF de l'utilisateur invité.
- Aucun compte de test résiduel : seuls `admin@cem.local` et son identité Keycloak restent.
- `sh -n scripts/keycloak-setup.sh` : syntaxe valide.

---

## 6. Améliorations possibles

1. **Tests visuels automatisés** : ajouter des captures de référence (Storybook ou Playwright) pour détecter les régressions CSS.
2. **Accessibilité** : audit WCAG complet (contrastes, navigation clavier, lecteurs d'écran), notamment sur le sélecteur de langue et les messages d'erreur.
3. **Thème e-mail** : personnaliser les e-mails Keycloak (invitation, réinitialisation) pour prolonger l'identité CEM.
4. **Thème de compte** : `accountThemeImplementation` est à `none` ; une page de compte CEM pourrait être ajoutée plus tard.
5. **Mode sombre** : la charte est claire uniquement ; prévoir `prefers-color-scheme` si le besoin apparaît.
6. **Versionnement du thème** : aligner `themeVersion` sur les releases et documenter la procédure de rollback.
7. **Externalisation des textes** : certains libellés sont en dur dans `Template.tsx` ; les déplacer dans `i18n.ts` faciliterait une future traduction.
8. **Optimisation du logo** : proposer une version WebP/AVIF et des tailles adaptées pour réduire le poids.
9. **Tests de compatibilité** : vérifier le rendu sur les versions Keycloak supportées (22 à 26) et documenter la matrice.
10. **CI de build** : automatiser la construction et la publication du JAR pour éviter les déploiements manuels.

---

## 7. Conclusion

Le thème `cem` couvre l'ensemble du parcours d'authentification et d'invitation avec une identité visuelle fidèle à la Caisse d'Épargne. Il est autonome, reproductible et déployé sur Keycloak 26. Les prochains chantiers sont l'automatisation des tests visuels, l'audit d'accessibilité et la personnalisation des e-mails.
