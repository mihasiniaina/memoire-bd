import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { readFile, readdir } from 'node:fs/promises';
import {
  basename,
  dirname,
  extname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from 'node:path';
import { fileURLToPath } from 'node:url';
import Handlebars from 'handlebars';
import puppeteer, { type Browser } from 'puppeteer';
import { STORAGE_SETTINGS } from '../../../common/settings/storage.settings.js';
import { FileStorageService } from '../../../infrastructure/storage/file-storage.service.js';
import type { AttestationData } from '../types/attestation.types.js';
import { pdf as pdfToImg } from 'pdf-to-img';

const TEMPLATES_DIR = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../templates',
);

const MIME_BY_EXT: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

/**
 * Génère les PDF d'attestation : gabarit Handlebars rendu en HTML, puis converti
 * en PDF par un navigateur Puppeteer partagé (fermé à l'arrêt du module).
 */
@Injectable()
export class AttestationPdfService implements OnModuleDestroy {
  private readonly logger = new Logger(AttestationPdfService.name);
  private readonly hbs = Handlebars.create();

  private stylesCss: string | undefined;
  private browser: Browser | null = null;
  private template: Handlebars.TemplateDelegate | null = null;
  private logoDataUri: string | null = null;

  constructor(private readonly fileStorage: FileStorageService) {
    this.registerHelpers();
  }

  /** Ferme le navigateur Puppeteer à l'arrêt du module. */
  async onModuleDestroy(): Promise<void> {
    await this.browser?.close().catch(() => undefined);
    this.browser = null;
  }

  /**
   * Génère le PDF puis délègue son enregistrement à FileStorageService.
   *
   * @param data - Données de l'attestation.
   * @returns Le chemin relatif à STORAGE_ROOT, à enregistrer en base.
   */
  async generateAndSave(data: AttestationData): Promise<string> {
    const buffer = await this.generateBuffer(data);
    return this.fileStorage.savePdf(
      { buffer, name: data.reference },
      'attestation',
    );
  }

  /** Génère le PDF de l'attestation en mémoire. */
  async generateBuffer(data: AttestationData): Promise<Buffer> {
    const html = await this.renderHtml(data);
    return this.htmlToPdf(html);
  }

  /** Convertit la première page d'un PDF en image PNG (échelle 2). */
  async renderFirstPageAsPng(pdf: Buffer): Promise<Buffer> {
    const document = await pdfToImg(pdf, { scale: 2 });
    const page = await document.getPage(1);
    return Buffer.from(page);
  }

  /** Supprime un PDF d'attestation du disque. */
  async delete(relativePath: string): Promise<void> {
    await this.fileStorage.deletePdf(relativePath);
  }

  /** Déclare les helpers Handlebars du gabarit : `eq`, `trim` et `civilite`. */
  private registerHelpers(): void {
    this.hbs.registerHelper('eq', (a: unknown, b: unknown) => a === b);
    this.hbs.registerHelper(
      'trim',
      (value?: string | null) => value?.trim() ?? '',
    );

    this.hbs.registerHelper('civilite', (sexe?: string) => {
      const s = (sexe ?? '').trim().toUpperCase();
      return s.startsWith('F') ? 'Madame' : 'Monsieur';
    });
  }

  /** Compile le gabarit principal et ses partiels au premier appel, puis le garde en cache. */
  private async getTemplate(): Promise<Handlebars.TemplateDelegate> {
    if (this.template) return this.template;

    const partialsDir = join(TEMPLATES_DIR, 'partials');
    for (const file of await readdir(partialsDir)) {
      if (extname(file) !== '.hbs') continue;
      const name = basename(file, '.hbs');
      const source = await readFile(join(partialsDir, file), 'utf-8');
      this.hbs.registerPartial(name, source);
    }

    const main = await readFile(
      join(TEMPLATES_DIR, 'attestation.hbs'),
      'utf-8',
    );
    this.template = this.hbs.compile(main);
    return this.template;
  }

  /** Produit le HTML de l'attestation avec le logo, l'image de la carte et la date en français. */
  private async renderHtml(data: AttestationData): Promise<string> {
    const template = await this.getTemplate();

    return template({
      ...data,
      styles: await this.getStyles(),
      logoCem: await this.getLogo(),
      image: await this.toDataUri(data.image),
      date: new Date(data.datePEC).toLocaleDateString('fr-FR', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      }),
    });
  }

  /**
   * Feuille de style compilée des gabarits (scripts/build-attestation-css.mjs),
   * lue au premier appel puis gardée en cache. Remplace Tailwind chargé depuis
   * un CDN à chaque PDF (D7).
   */
  private async getStyles(): Promise<string> {
    this.stylesCss ??= await readFile(
      join(TEMPLATES_DIR, 'assets', 'attestation.css'),
      'utf-8',
    );
    return this.stylesCss;
  }

  /** Charge le logo CEM en data URI au premier appel, puis le garde en cache. */
  private async getLogo(): Promise<string> {
    if (this.logoDataUri) return this.logoDataUri;
    const buffer = await readFile(
      join(TEMPLATES_DIR, 'assets', 'cem-2026.jpg'),
    );
    this.logoDataUri = `data:image/jpeg;base64,${buffer.toString('base64')}`;
    return this.logoDataUri;
  }

  /**
   * Convertit une image du stockage en data URI. Renvoie `null` si le chemin sort de
   * STORAGE_ROOT, si l'extension n'est pas une image ou si le fichier est absent.
   */
  private async toDataUri(
    relativePath?: string | null,
  ): Promise<string | null> {
    if (!relativePath) return null;

    if (isAbsolute(relativePath)) return null;
    const absolute = resolve(STORAGE_SETTINGS.root, relativePath);
    const fromRoot = relative(STORAGE_SETTINGS.root, absolute);
    if (
      fromRoot === '..' ||
      fromRoot.startsWith(`..${sep}`) ||
      isAbsolute(fromRoot)
    )
      return null;

    const mime = MIME_BY_EXT[extname(absolute).toLowerCase()];
    if (!mime) return null;

    try {
      const buffer = await readFile(absolute);
      return `data:${mime};base64,${buffer.toString('base64')}`;
    } catch {
      this.logger.warn(`Image not found: ${relativePath}`);
      return null;
    }
  }

  /** Renvoie le navigateur Puppeteer, relancé s'il n'est plus connecté. */
  private async getBrowser(): Promise<Browser> {
    if (this.browser?.connected) return this.browser;

    this.browser = await puppeteer.launch({
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
      ],
    });
    return this.browser;
  }

  /** Imprime le HTML en PDF A4 sans marges, après chargement des polices ; la page est toujours fermée. */
  private async htmlToPdf(html: string): Promise<Buffer> {
    const browser = await this.getBrowser();
    const page = await browser.newPage();
    try {
      // Tout est intégré au HTML (styles, logo, carte en data URI) : aucune
      // ressource réseau à attendre au-delà du chargement.
      await page.setContent(html, { waitUntil: 'load' });
      await page.evaluate(() => document.fonts.ready);
      await page.emulateMediaType('print');

      const pdf = await page.pdf({
        format: 'A4',
        printBackground: true,
        preferCSSPageSize: true,
        margin: { top: 0, right: 0, bottom: 0, left: 0 },
      });
      return Buffer.from(pdf);
    } finally {
      await page.close().catch(() => undefined);
    }
  }
}
