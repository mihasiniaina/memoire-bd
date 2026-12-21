import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import Handlebars from 'handlebars';
import puppeteer, { type Browser } from 'puppeteer';
import type { ActionLisibleDto, PeriodeLisibleDto } from '../dtos/journal.dto.js';
import { formaterDate } from '../presentation/journal-formatter.js';

const TEMPLATES = resolve(dirname(fileURLToPath(import.meta.url)), '../templates');
const LOGO = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../attestation/templates/assets/cem-2026.jpg',
);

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

  /** Imprime le journal en PDF A4 avec la pagination en pied de page ; la page est toujours fermée. */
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

  /** Charge le logo CEM en data URI, ou `null` s'il est introuvable. */
  private async logo(): Promise<string | null> {
    try {
      return `data:image/jpeg;base64,${(await readFile(LOGO)).toString('base64')}`;
    } catch {
      return null;
    }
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
