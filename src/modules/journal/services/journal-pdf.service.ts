import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import Handlebars from 'handlebars';
import puppeteer, { type Browser } from 'puppeteer';
import type { ActionLisibleDto, PeriodeLisibleDto } from '../dtos/journal.dto.js';
import { formaterDate } from '../presentation/journal-formatter.js';

const TEMPLATES = resolve(dirname(fileURLToPath(import.meta.url)), '../templates');
/**
 * Logo réduit (360 px de large) : le logo de l'attestation fait 7 757 px et
 * pesait 443 Ko dans chaque export, pour un affichage de 42 px de haut.
 */
const LOGO = join(TEMPLATES, 'assets/logo-journal.jpg');

/** Rendu PDF du journal des actions (Handlebars + Puppeteer). */
@Injectable()
export class JournalPdfService implements OnModuleDestroy {
  private readonly hbs = Handlebars.create();
  private template?: Handlebars.TemplateDelegate;
  private browser: Browser | null = null;

  /** Ferme le navigateur Puppeteer à l'arrêt du module. */
  async onModuleDestroy(): Promise<void> {
    await this.browser?.close().catch(() => undefined);
    this.browser = null;
  }

  /** Produit le HTML du journal (gabarit compilé au premier appel), avec la date d'édition et le logo. */
  async rendreHtml(periode: PeriodeLisibleDto, actions: ActionLisibleDto[]): Promise<string> {
    this.template ??= this.hbs.compile(
      await readFile(join(TEMPLATES, 'journal.hbs'), 'utf-8'),
    );
    return this.template({
      periode,
      actions,
      nombreActions: actions.length,
      editeLe: formaterDate(new Date()),
      logo: await this.logo(),
    });
  }

  /**
   * Imprime le journal en PDF A4 avec la pagination en pied de page ; la page est
   * toujours fermée. `tagged` et `outline` sont désactivés : l'arbre d'accessibilité
   * multipliait la taille du fichier par plus de 4 pour un document d'archive.
   */
  async generer(periode: PeriodeLisibleDto, actions: ActionLisibleDto[]): Promise<Buffer> {
    const html = await this.rendreHtml(periode, actions);
    const navigateur = await this.navigateur();
    const page = await navigateur.newPage();
    try {
      await page.setContent(html, { waitUntil: 'load' });
      const pdf = await page.pdf({
        format: 'A4',
        printBackground: true,
        preferCSSPageSize: true,
        tagged: false,
        outline: false,
        displayHeaderFooter: true,
        headerTemplate: '<span></span>',
        footerTemplate:
          '<div style="width:100%;font-size:8px;color:#64748b;text-align:center;">' +
          'Page <span class="pageNumber"></span> / <span class="totalPages"></span></div>',
      });
      return Buffer.from(pdf);
    } finally {
      await page.close().catch(() => undefined);
    }
  }

  private logoCache?: Promise<string | null>;

  /** Charge le logo CEM en data URI (une seule fois), ou `null` s'il est introuvable. */
  private logo(): Promise<string | null> {
    this.logoCache ??= readFile(LOGO)
      .then((buffer) => `data:image/jpeg;base64,${buffer.toString('base64')}`)
      .catch(() => null);
    return this.logoCache;
  }

  /** Renvoie le navigateur Puppeteer, relancé s'il n'est plus connecté. */
  private async navigateur(): Promise<Browser> {
    if (this.browser?.connected) return this.browser;
    this.browser = await puppeteer.launch({
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
    });
    return this.browser;
  }
}
