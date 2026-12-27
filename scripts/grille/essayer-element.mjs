/**
 * Ouvre un élément interactif comme la page de l'application : même document, même cadre isolé, vraies lectures.
 * Le document vient du dépôt `memoire-fd`, posé à côté de celui-ci.
 */
import puppeteer from 'puppeteer';
import { setTimeout as attendre } from 'node:timers/promises';

const ATTENTE_MS = 2_500;
const DOCUMENT = new URL('../../../memoire-fd/src/features/assistant/presentation/sandbox/sandboxDocument.ts', import.meta.url);
let navigateur;
let enDocument;

/** Avant le premier appel au modèle : sans la page de l'application, l'essai ne prouverait rien. */
export async function verifierDocument() {
  ({ sandboxDocument: enDocument } = await import(DOCUMENT.href));
}

/** `lire` : même lecture, mêmes droits que dans l'application. */
export async function essayerElement(html, lire) {
  if (!enDocument) await verifierDocument();
  navigateur ??= await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'] });
  const page = await navigateur.newPage();
  const problemes = new Set();
  let lectures = 0;
  try {
    await page.setViewport({ width: 390, height: 800 });
    await page.setRequestInterception(true);
    page.on('request', (requete) => {
      if (/^(data|blob|about):/.test(requete.url())) return void requete.continue();
      problemes.add('demande une adresse externe');
      void requete.abort();
    });
    await page.exposeFunction('__recevoir', async ({ methode, valeurs }) => {
      if (methode === 'erreur') problemes.add(`erreur : ${String(valeurs[0]).slice(0, 150)}`);
      if (methode !== 'lire') return {};
      lectures++;
      try { return { resultat: await lire(valeurs[0], valeurs[1]) }; } catch (erreur) {
        problemes.add(`lecture refusée : ${valeurs[0]}`);
        return { erreur: erreur.message };
      }
    });
    page.setDefaultTimeout(10_000);
    await page.evaluate((srcdoc) => {
      const cadre = document.createElement('iframe');
      Object.assign(cadre, { srcdoc, sandbox: 'allow-scripts allow-forms' });
      cadre.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0';
      addEventListener('message', async ({ data, source }) => {
        if (source !== cadre.contentWindow) return;
        const reponse = await globalThis.__recevoir(data);
        if (data.id) source.postMessage({ id: data.id, ...reponse }, '*');
      });
      document.body.append(cadre);
    }, enDocument(html));
    await attendre(ATTENTE_MS);
    const cadre = page.frames().find((frame) => frame !== page.mainFrame());
    // Une boucle sans fin dans le code empêche toute réponse.
    const vu = await Promise.race([
      cadre?.evaluate(() => ({ texte: document.body.innerText.trim().length, large: document.documentElement.scrollWidth })).catch(() => null),
      attendre(5_000).then(() => null),
    ]);
    if (!vu) problemes.add('ne répond plus');
    else {
      if (vu.texte < 20) problemes.add('rien ne s’affiche');
      if (vu.large > 395) problemes.add('déborde sur un téléphone');
    }
    if (lectures === 0) problemes.add('ne lit aucune donnée');
  } catch (erreur) {
    problemes.add(`ne s’ouvre pas : ${erreur.message.slice(0, 150)}`);
  } finally {
    await Promise.race([page.close().catch(() => {}), attendre(3_000)]);
    // Une page bloquée gênerait les essais suivants.
    if (problemes.has('ne répond plus')) await fermerNavigateur();
  }
  return { lectures, problemes: [...problemes] };
}

export async function fermerNavigateur() {
  const ancien = navigateur;
  navigateur = undefined;
  await Promise.race([ancien?.close().catch(() => {}), attendre(3_000)]);
  ancien?.process()?.kill('SIGKILL');
}
