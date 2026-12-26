/**
 * Ouvre un élément interactif dans un navigateur sans réseau, avec les vraies lectures.
 * Ce n'est pas l'isolement de l'application : on vérifie seulement que le code marche.
 */
import puppeteer from 'puppeteer';
import { setTimeout as attendre } from 'node:timers/promises';

const ATTENTE_MS = 2_500;
let navigateur;

/** `lire` : même lecture, mêmes droits que dans l'application. */
export async function essayerElement(html, lire) {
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
    page.on('pageerror', (erreur) => problemes.add(`erreur du code : ${String(erreur.message ?? erreur).slice(0, 150)}`));
    page.on('dialog', (fenetre) => { problemes.add('ouvre une fenêtre du navigateur'); void fenetre.dismiss(); });
    await page.exposeFunction('__lire', async (outil, args) => {
      lectures++;
      try { return { resultat: await lire(outil, args) }; } catch (erreur) {
        problemes.add(`lecture refusée : ${outil}`);
        return { erreur: erreur.message };
      }
    });
    await page.evaluateOnNewDocument(() => {
      globalThis.assistant = {
        lire: async (outil, args) => {
          const { resultat, erreur } = await globalThis.__lire(outil, args ?? {});
          if (erreur) throw new Error(erreur);
          return resultat;
        },
        preparer: async () => ({ affichee: true }), repondre: async () => {}, quandChange: () => {},
      };
    });
    // Une boucle sans fin dans le code bloquerait la page : le délai la signale.
    page.setDefaultTimeout(10_000);
    await page.goto('about:blank');
    await page.setContent(`<!doctype html><html lang="fr"><body>${html}</body></html>`, { waitUntil: 'load' });
    await attendre(ATTENTE_MS);
    const vu = await Promise.race([
      page.evaluate(() => ({ texte: document.body.innerText.trim().length, large: document.documentElement.scrollWidth })),
      attendre(5_000).then(() => null),
    ]);
    if (!vu) problemes.add('la page ne répond plus');
    else {
      if (vu.texte < 20) problemes.add('rien ne s’affiche');
      if (vu.large > 400) problemes.add('déborde sur un téléphone');
    }
    if (lectures === 0) problemes.add('ne lit aucune donnée');
  } catch (erreur) {
    problemes.add(`ne s’ouvre pas : ${erreur.message.slice(0, 150)}`);
  } finally {
    await page.close().catch(() => {});
  }
  return { lectures, problemes: [...problemes] };
}

export async function fermerNavigateur() {
  await navigateur?.close();
  navigateur = undefined;
}
