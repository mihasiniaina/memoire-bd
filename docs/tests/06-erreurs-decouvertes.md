# Erreurs découvertes pendant les corrections

Erreurs repérées en corrigeant les points des rapports 01 à 04, mais qui n'en font
pas partie. Elles seront traitées une fois toutes les corrections prévues terminées.

Statut : **à corriger**, **corrigé** (avec le commit) ou **à décider**.

| # | Gravité | Où | Constat | Statut |
|---|---|---|---|---|
| E1 | Moyen | Tests back (vitest) | Quand la commande est lancée depuis un dossier écrit `c:` en minuscule, vitest est chargé deux fois. Les fichiers qui importent `vitest` explicitement échouaient alors au chargement (« Cannot read properties of undefined (reading 'config') »). C'était la cause des 3 échecs « intermittents ». | Corrigé (`8cc7eb0`) : imports explicites retirés |
| E2 | Mineur | `src/modules/suppression/demande-suppression.service.spec.ts` (l. 521, 533, 565, 580) | 4 erreurs de typage TS18047 (`charge` peut être `null`). Les tests passent, mais `tsc` sur les tests échoue. | À corriger |
| E3 | Mineur | `tsconfig.json` (back) | Il inclut `keycloak-theme/`, si bien que `tsc -p tsconfig.json` remonte des centaines d'erreurs (JSX, modules keycloakify). Seul `tsconfig.build.json` compile proprement. | À corriger |
| E4 | Mineur | `src/modules/attestation/use-cases/attestation.save.ts:16` | Import inutilisé `CreateAttestation` (avertissement oxlint). | À corriger |
| E5 | Majeur (dev) | Devcontainer | Le `node_modules` est partagé entre Windows et le conteneur Linux. Un `npm install` dans le conteneur retire les modules natifs Windows et corrompt PGlite (« CompileError f64.add »), et inversement (canvas Linux absent → aperçu de PEC en 500). | À corriger : volume `node_modules` dédié |
| E6 | Moyen (dev) | Devcontainer | `nest start --watch` dans le conteneur ne voit pas les fichiers modifiés depuis Windows : l'API garde l'ancien code jusqu'à un redémarrage manuel. | À corriger : surveillance par polling |
| E7 | Moyen | Migrations Prisma | Les index d'expression ou partiels créés en SQL (`attestations_doublon_uniq`, `lieux_nom_uniq`, `categories_prestataire_nom_uniq`, `prestataires_nif_key`, `prestataires_stat_key`) n'existent pas dans le schéma Prisma. Un futur `prisma migrate dev` risque de vouloir les supprimer. | À vérifier |
| E8 | Mineur | `scripts/keycloak-setup.sh` | Le SMTP par défaut reste `mailpit:1025`, alors qu'aucun Mailpit ne tourne. Une réinstallation du realm sans variables SMTP recasse les invitations (U2). | À corriger : ajouter Mailpit au compose, ou Gmail par défaut |
| E9 | Mineur | Messages d'API | Le message de référence absente (A5) porte des marques de genre (« indiqué(e) », « utilisé(e) »). Les messages de validation citent le nom technique du champ (« dateNaissance »). | À corriger : libellés et genre par entité ou champ |
| E10 | Mineur | `src/common/errors/soft-delete.errors.ts` | Les messages affichent le nom technique du modèle (« (Lieu) », « (Attestation) »). | À corriger |
| E11 | Mineur | Front `api.ts` (STATUS_MESSAGES 413) et upload PDF | Le message 413 affiche « 2 Mo » en dur, alors que les limites viennent de `UPLOAD_MAX_*`. Le PDF de convention trop gros renvoie « Fichier trop volumineux. » sans la limite. | À corriger |
| E12 | Mineur | Front, S6 | Les images (cartes) chargées hors du client API ne comptent pas comme activité. Après 30 min passées uniquement à regarder des cartes, la fenêtre « Session expirée » peut apparaître alors que la session serveur est encore valide. | À décider |
| E13 | Mineur | Dépôt front | Pas de `.gitattributes` : les fichiers générés (types d'API) basculent LF/CRLF à chaque régénération. | À corriger |
| E14 | Info | `vitest.config.ts` (back) | Avertissement : le plugin `vite-tsconfig-paths` est redondant, Vite gère nativement les chemins du tsconfig (`resolve.tsconfigPaths`). | À corriger |
| E15 | Moyen | `organizational-structure.controller.ts` (routes `agencies/:code-agence`, `directions/:code-direction`, `services/:code-service`) | Express lit `:code-agence` comme un paramètre `code` suivi du texte fixe `-agence`. Les URL réelles étaient donc `/agencies/A-TSA-agence`. Pire : les PATCH lisaient `code-agence`, toujours `undefined`, et le front n'insérait pas le code dans l'URL. Renommer une agence, une direction ou un service, ou déplacer un service, ne pouvait pas fonctionner. | Corrigé : routes `:code`, front et test HTTP |
| E16 | Majeur | Modification d'une PEC | Le changement de bénéficiaire était ignoré en silence : le type d'entrée s'écrivait `idpBenificiaire`, et le dépôt envoyait `idpBeneficiary`, un champ que Prisma ne connaît pas. Les deux fautes se compensaient. | Corrigé (`10b0bee`, avec D9) |
| E17 | Mineur | Front, `scripts/split-api-types.mjs` | Les chemins `/auth`, `/journal`, `/deletion-requests`, `/roles`, `/groupes`, `/invitations` et `/notifications` ne sont rattachés à aucun domaine et tombent dans `default`. | À corriger |
| E18 | Info | D12, PR3 (temps de réponse) | Les 620 ms (liste des agents) et ~1 s (envoi de fichier) relevés pendant les tests ne se reproduisent pas dans le code : cas d'usage 5–7 ms, écriture de 500 Ko 8–14 ms. Cause probable : renouvellement du jeton ou lenteur du montage Windows. Un journal des requêtes lentes (`REQUETE_LENTE_MS`, 500 ms par défaut) a été ajouté pour les repérer. | À surveiller |
| E19 | Moyen (dev) | Devcontainer, `dist/modules/attestation/templates/` | Les modèles Handlebars disparaissent régulièrement du `dist` du conteneur (la recompilation ne les recopie pas toujours) : la génération du PDF échoue alors. | À corriger : vérifier `assets` dans `nest-cli.json` et le mode watch |
| E20 | Mineur | Logo CEM de l'attestation | L'image JPG du logo pèse 443 Ko, si bien que chaque PDF de PEC fait environ 475 Ko. | À corriger : logo compressé ou en SVG |
