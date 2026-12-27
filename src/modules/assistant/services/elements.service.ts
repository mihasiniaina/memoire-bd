import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import type { UtilisateurAuthentifie } from '../../auth/auth.types.js';
import { copies, HTML_MAX, type DonneesConnues } from '../domain/element.js';
import type { ElementDto, ElementResumeDto } from '../dtos/assistant.dto.js';
import { ExecuteurOutilsService } from './executeur-outils.service.js';

const RESUME = { id: true, titre: true, creeLe: true } as const;

/** Éléments interactifs d'une conversation, et lectures qu'ils demandent. */
@Injectable()
export class ElementsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly executeur: ExecuteurOutilsService,
  ) {}

  /**
   * Enregistre l'élément tel quel : c'est l'isolement du navigateur qui protège, pas un filtre.
   * Ce que le modèle vient de lire, l'élément doit le relire au lieu de le recopier.
   */
  async creer(conversationId: string, bruts: unknown, connus: DonneesConnues = { lus: [], dits: '' }): Promise<ElementResumeDto> {
    const { titre, html } = (bruts ?? {}) as { titre?: unknown; html?: unknown };
    if (typeof titre !== 'string' || !titre.trim() || typeof html !== 'string' || !html.trim()) {
      throw new BadRequestException('Le titre et le HTML sont obligatoires.');
    }
    if (html.length > HTML_MAX) throw new BadRequestException(`HTML trop long : ${HTML_MAX} caractères au plus.`);
    // Le cadre refuse ce code : le dire au modèle tout de suite évite d'ouvrir un élément sans effet.
    if (/<[a-z][^>]*\son[a-z]+\s*=/i.test(html)) throw new BadRequestException('Attribut onclick, oninput ou semblable interdit : utilise addEventListener.');
    if (/(?:^|[^.\w$]|\bwindow\.)(?:alert|confirm|prompt)\s*\(/.test(html)) {
      throw new BadRequestException('alert, confirm et prompt sont coupés : affiche le message dans l’élément, avec la classe « erreur ».');
    }
    if (connus.lus.length > 0 && !html.includes('assistant.lire')) {
      throw new BadRequestException('Données recopiées : lis-les dans l’élément avec assistant.lire, sinon elles seront vite dépassées.');
    }
    const recopies = copies(html, connus);
    if (recopies.length > 0) {
      throw new BadRequestException(`Données recopiées dans le HTML (${recopies.slice(0, 5).join(', ')}) : laisse ces places vides et remplis-les avec assistant.lire.`);
    }
    return this.prisma.elementAssistant.create({
      data: { conversationId, titre: titre.trim().slice(0, 120), html },
      select: RESUME,
    });
  }

  lister(conversationId: string): Promise<ElementResumeDto[]> {
    return this.prisma.elementAssistant.findMany({
      where: { conversationId }, select: RESUME, orderBy: { creeLe: 'asc' },
    });
  }

  async lire(id: string, utilisateur: UtilisateurAuthentifie, conversationId?: string): Promise<ElementDto> {
    const element = await this.prisma.elementAssistant.findFirst({
      where: { id, conversationId, conversation: { utilisateurId: utilisateur.id } },
      select: { ...RESUME, html: true },
    });
    if (!element) throw new NotFoundException('Élément introuvable.');
    return element;
  }

  /** Lecture demandée par un élément : mêmes outils, mêmes droits, liste non coupée. */
  async donnees(nom: string, bruts: unknown, utilisateur: UtilisateurAuthentifie): Promise<unknown> {
    const outil = this.executeur.trouver(nom, utilisateur);
    if (outil.genre !== 'consultation') throw new BadRequestException('Cette fonction ne lit pas de données.');
    return outil.executer(await this.executeur.valider(outil, bruts, utilisateur), { utilisateur, complet: true });
  }
}
