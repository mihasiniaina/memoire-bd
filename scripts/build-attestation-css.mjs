#!/usr/bin/env node
/**
 * Compile la feuille de style du PDF d'attestation (D7).
 *
 * Le gabarit chargeait Tailwind depuis un CDN à chaque génération : téléchargement
 * et compilation dans la page (≈ 0,5 s par PEC), et PDF sans mise en forme hors
 * connexion. Les classes des gabarits sont compilées ici une fois pour toutes dans
 * `src/modules/attestation/templates/assets/attestation.css`, versionné.
 *
 * Tailwind est installé dans un dossier temporaire : il ne devient pas une
 * dépendance du projet et le node_modules partagé avec le conteneur n'est pas touché.
 *
 * Après une modification des classes d'un gabarit : npm run build:attestation-css
 */
import { execFileSync, execSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const VERSION = '4';
const racine = resolve(import.meta.dirname, '..');
const gabarits = join(racine, 'src', 'modules', 'attestation', 'templates');
const sortie = join(gabarits, 'assets', 'attestation.css');
const versPosix = (chemin) => chemin.replaceAll('\\', '/');

const temp = mkdtempSync(join(tmpdir(), 'attestation-css-'));
try {
  // Arguments fixes : la commande peut passer par le shell (npm.cmd sous Windows).
  execSync(
    `npm install --no-save --no-audit --no-fund tailwindcss@${VERSION} @tailwindcss/cli@${VERSION}`,
    { cwd: temp, stdio: 'inherit' },
  );
  const entree = join(temp, 'entree.css');
  writeFileSync(
    entree,
    [
      '@import "tailwindcss" source(none);',
      `@source "${versPosix(join(gabarits, 'attestation.hbs'))}";`,
      `@source "${versPosix(join(gabarits, 'partials'))}/*.hbs";`,
      '',
    ].join('\n'),
  );
  execFileSync(
    process.execPath,
    [join(temp, 'node_modules', '@tailwindcss', 'cli', 'dist', 'index.mjs'), '-i', entree, '-o', sortie, '--minify'],
    { cwd: temp, stdio: 'inherit' },
  );
  console.log(`Feuille de style écrite : ${sortie}`);
} finally {
  rmSync(temp, { recursive: true, force: true });
}
