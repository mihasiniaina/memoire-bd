# Thème Keycloak CEM — Frais Médicaux

Thème de connexion Keycloakify pour l'espace **Frais Médicaux** de la Caisse
d'Épargne Madagascar.

Le projet est autonome : il ne dépend pas du backend NestJS et ne partage que
l'identité visuelle CEM (logo, couleurs, typographie).

## Prérequis

- Node.js 20 ou supérieur
- Maven 3.9 ou supérieur
- JDK 21

## Développement

```bash
npm install
npm run dev
```

Le serveur Vite affiche les pages Keycloak avec un contexte simulé.

## Construction du thème

```bash
npm run build-keycloak-theme
```

Les archives sont générées dans `dist_keycloak/` :

- `keycloak-theme-for-kc-22-to-25.jar` pour Keycloak 22 à 25 ;
- `keycloak-theme-for-kc-all-other-versions.jar` pour les autres versions,
  dont Keycloak 26.

## Déploiement

Copier le JAR adapté dans le dossier `providers` de Keycloak, puis redémarrer
le serveur :

```bash
docker cp dist_keycloak/keycloak-theme-for-kc-all-other-versions.jar \
  keycloak-dev:/opt/keycloak/providers/keycloak-theme-cem.jar
docker restart keycloak-dev
```

Activer ensuite le thème sur le realm :

```bash
kcadm.sh update realms/cem \
  -s loginTheme=cem \
  -s internationalizationEnabled=true \
  -s 'supportedLocales=["fr"]' \
  -s defaultLocale=fr
```

Le thème `cem` prend en charge la connexion, la mise à jour du profil, le
changement de mot de passe, la vérification d'adresse e-mail et les pages
d'action des invitations.

## Structure

- `src/login/Template.tsx` : structure de marque et panneau de formulaire.
- `src/login/styles.css` : identité visuelle CEM et styles des écrans Keycloak.
- `src/login/pages/Info.tsx` : pages d'information et d'action (invitations).
- `src/login/KcPage.tsx` : sélection des pages et branchement du Template.
- `public/img/logo-cem.png` : logo officiel Caisse d'Épargne Madagascar.
