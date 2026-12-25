import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { dateAujourdhuiAntananarivo } from '../../../common/date.util.js';
import { messageClient } from '../../../common/errors/message-client.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import type { UtilisateurAuthentifie } from '../../auth/auth.types.js';
import { redigerConsigne } from '../domain/consigne.js';
import { ErreurAssistant, type CodeErreur, type ErreurLisible } from '../domain/erreurs.js';
import { HORS_CHAMP, SIGNALER_LIMITE, limiteChamp, limiteDroit, limiteFonction, type Limite } from '../domain/limite.js';
import { DEMANDER_PRECISION, lirePrecisions, texteDesPrecisions, type Precision } from '../domain/precision.js';
import type { ActionAssistantDto, CapaciteDto, ConversationDto, ConversationResumeDto, ElementResumeDto, ModifierConversationDto, PageConversationsDto } from '../dtos/assistant.dto.js';
import {
  ModeleLangage,
  type AppelOutil,
  type DemandeModele,
  type MessageTexte,
  type ResultatOutil,
} from '../modele/modele.port.js';
import { ActionsService, versDto } from './actions.service.js';
import { ElementsService } from './elements.service.js';
import { ExecuteurOutilsService } from './executeur-outils.service.js';

const ETAPES_MAXIMUM = 8;
const MESSAGES_RELUS = 20;
const RESULTAT_LONGUEUR_MAX = 20_000;

/** Événements envoyés au navigateur pendant la réponse. */
export type Evenement =
  | { type: 'conversation'; id: string }
  | { type: 'texte'; texte: string }
  | { type: 'outil'; nom: string }
  | { type: 'action'; action: ActionAssistantDto }
  | { type: 'element'; element: ElementResumeDto }
  | { type: 'precision'; questions: Precision[] }
  | ({ type: 'limite' } & Limite)
  | ({ type: 'erreur'; code: CodeErreur } & ErreurLisible)
  | { type: 'fin' };

const PAR_PAGE = 30;
const RESUME = { id: true, titre: true, activeLe: true, epinglee: true } as const;
/** Messages montrés à l'écran : pas les suivis d'action écrits par l'application. */
const AFFICHABLE = { OR: [{ saisi: true }, { role: 'ASSISTANT' as const }] };

/** Conversation avec le modèle : historique, boucle d'outils, limites. */
@Injectable()
export class ConversationService {
  /** Conversations en cours de réponse, dans ce processus, avec de quoi les arrêter. */
  private readonly enCours = new Map<string, AbortController>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly modele: ModeleLangage,
    private readonly executeur: ExecuteurOutilsService,
    private readonly actions: ActionsService,
    private readonly elements: ElementsService,
  ) {}

  /**
   * Réserve la conversation, puis enregistre la question. Lève avant tout envoi.
   * L'appelant enchaîne avec `repondre`, qui libère la conversation.
   */
  async ouvrir(
    utilisateur: UtilisateurAuthentifie,
    question: string,
    conversationId?: string,
  ): Promise<string> {
    if (!conversationId) {
      const { id } = await this.prisma.conversationAssistant.create({
        data: {
          utilisateurId: utilisateur.id,
          titre: question.slice(0, 120),
          messages: { create: { role: 'UTILISATEUR', saisi: true, texte: question } },
        },
      });
      this.enCours.set(id, new AbortController());
      return id;
    }
    const { id } = await this.trouver(utilisateur, conversationId);
    // Sans attente entre les deux lignes : deux envois simultanés ne passent pas ensemble.
    if (this.enCours.has(id)) throw new ConflictException('L’assistant répond déjà dans cette conversation.');
    this.enCours.set(id, new AbortController());
    try {
      if (!(await this.resteSansReponse(id, question))) {
        await this.prisma.messageAssistant.create({
          data: { conversationId: id, role: 'UTILISATEUR', saisi: true, texte: question },
        });
      }
      await this.prisma.conversationAssistant.update({ where: { id }, data: { activeLe: new Date() } });
      return id;
    } catch (erreur) {
      this.enCours.delete(id);
      throw erreur;
    }
  }

  /** Vrai quand on réessaie après une panne : la même question attend encore, sans rien à l'écran. */
  private async resteSansReponse(conversationId: string, question: string): Promise<boolean> {
    const derniere = await this.prisma.messageAssistant.findFirst({
      where: { conversationId, texte: { not: '' } },
      orderBy: { id: 'desc' },
    });
    if (!derniere?.saisi || derniere.texte !== question) return false;
    const depuis = { gte: derniere.creeLe };
    const [actions, elements] = await Promise.all([
      this.prisma.actionAssistant.count({ where: { conversationId, creeeLe: depuis } }),
      this.prisma.elementAssistant.count({ where: { conversationId, creeLe: depuis } }),
    ]);
    return actions + elements === 0;
  }

  /** Boucle : le modèle répond ou demande des outils, jusqu'à la réponse finale. */
  async repondre(
    utilisateur: UtilisateurAuthentifie,
    conversationId: string,
    emettre: (evenement: Evenement) => void,
    fermeture: AbortSignal,
    elementOuvert?: string,
  ): Promise<void> {
    const suppression = this.enCours.get(conversationId) ?? new AbortController();
    this.enCours.set(conversationId, suppression);
    const signal = AbortSignal.any([fermeture, suppression.signal]);
    const bilan = { texte: '', jetonsEntree: 0, jetonsSortie: 0 };
    try {
      const outils = this.executeur.repartir(utilisateur);
      const permis = outils.filter(({ manquants }) => manquants.length === 0).map(({ outil }) => outil);
      const interdits = outils.filter(({ manquants }) => manquants.length > 0).map(({ outil }) => outil.nom);
      const demande: DemandeModele = {
        consigne: redigerConsigne(utilisateur.nom, dateAujourdhuiAntananarivo(), interdits),
        outils: [...permis, DEMANDER_PRECISION, SIGNALER_LIMITE],
        messages: await this.historique(conversationId),
        etapes: [],
      };
      if (elementOuvert) {
        const { titre, html } = await this.elements.lire(elementOuvert, utilisateur, conversationId);
        demande.messages.at(-1)!.texte += `\n\n[Élément ouvert à l’écran : « ${titre} »]\n${html}`;
      }
      let montre = false;

      for (let etape = 0; etape < ETAPES_MAXIMUM; etape++) {
        signal.throwIfAborted();
        let debut = true;
        const reponse = await this.modele.generer(
          demande,
          (morceau) => {
            const texte = debut && bilan.texte ? `\n\n${morceau}` : morceau;
            debut = false;
            bilan.texte += texte;
            emettre({ type: 'texte', texte });
          },
          signal,
        );
        bilan.jetonsEntree += reponse.jetonsEntree;
        bilan.jetonsSortie += reponse.jetonsSortie;
        if (reponse.probleme) throw new ErreurAssistant(reponse.probleme);
        if (reponse.appels.length === 0) {
          if (!bilan.texte && !montre) throw new ErreurAssistant('REPONSE_INVALIDE');
          return;
        }

        const resultats: ResultatOutil[] = [];
        /** Appels que l'application explique elle-même : le modèle n'a plus rien à dire. */
        let expliques = 0;
        let attendReponse = false;
        for (const appel of reponse.appels) {
          const { limite, action, element, precisions, ...resultat } = await this.appeler(appel, conversationId, utilisateur);
          resultats.push({ appel, ...resultat });
          if (action) emettre({ type: 'action', action });
          if (element) {
            expliques++;
            emettre({ type: 'element', element });
          }
          if (precisions) {
            attendReponse = true;
            emettre({ type: 'precision', questions: precisions });
            bilan.texte += `${bilan.texte ? '\n\n' : ''}${texteDesPrecisions(precisions)}`;
          }
          if (limite) {
            expliques++;
            emettre({ type: 'limite', ...limite });
            bilan.texte += `${bilan.texte ? '\n\n' : ''}${limite.titre}. ${limite.message}`;
          }
          if (action || limite || element || precisions) montre = true;
          else emettre({ type: 'outil', nom: appel.nom });
        }
        // La suite dépend de l'utilisateur.
        if (attendReponse) return;
        // Tout est expliqué à l'écran : inutile de dépenser un appel de plus.
        if (expliques === reponse.appels.length) return;
        demande.etapes.push({ brut: reponse.brut, resultats });
      }
      throw new ErreurAssistant('TROP_ETAPES');
    } catch (erreur) {
      // Conversation supprimée pendant la réponse : il n'y a plus personne à prévenir.
      if (!suppression.signal.aborted) throw erreur;
    } finally {
      try {
        // Même interrompue, une réponse commencée est gardée.
        if (!suppression.signal.aborted && (bilan.texte || bilan.jetonsSortie)) {
          await this.prisma.messageAssistant.create({ data: { conversationId, role: 'ASSISTANT', ...bilan } });
        }
      } finally {
        this.enCours.delete(conversationId);
      }
    }
  }

  /** Un échec d'outil est rendu au modèle ; un droit manquant est aussi montré à l'utilisateur. */
  private async appeler(
    { nom, arguments: bruts }: AppelOutil,
    conversationId: string,
    utilisateur: UtilisateurAuthentifie,
  ): Promise<{ contenu: string; erreur: boolean; limite?: Limite; action?: ActionAssistantDto; element?: ElementResumeDto; precisions?: Precision[] }> {
    if (nom === SIGNALER_LIMITE.nom) return this.signaler(bruts, utilisateur);
    if (nom === DEMANDER_PRECISION.nom) {
      const precisions = lirePrecisions(bruts);
      return precisions
        ? { contenu: 'Questions affichées à l’utilisateur.', erreur: false, precisions }
        : { contenu: 'Questions refusées : 1 à 3 questions, chacune avec au moins 2 choix différents.', erreur: true };
    }
    try {
      const outil = this.executeur.trouver(nom, utilisateur);
      if (outil.genre === 'action') {
        const action = await this.actions.proposer(outil, bruts, conversationId, utilisateur);
        const contenu =
          'Proposition affichée à l’utilisateur. RIEN n’est encore fait : lui seul peut confirmer avec le bouton.';
        return { contenu, erreur: false, action };
      }
      const arguments_ = await this.executeur.valider(outil, bruts, utilisateur);
      const contenu = JSON.stringify(await outil.executer(arguments_, { utilisateur }));
      if (contenu.length > RESULTAT_LONGUEUR_MAX) {
        return { contenu: 'Résultat trop long : précise la recherche.', erreur: true };
      }
      return { contenu, erreur: false };
    } catch (erreur) {
      const message = messageClient(erreur);
      return {
        contenu: message,
        erreur: true,
        ...(erreur instanceof ForbiddenException && { limite: { titre: 'Accès refusé', message } }),
      };
    }
  }

  /** Vérifie la raison donnée par le modèle : il ne peut pas inventer un refus. */
  private signaler(bruts: unknown, utilisateur: UtilisateurAuthentifie) {
    const { outil: nom, demande } = (bruts ?? {}) as { outil?: unknown; demande?: unknown };
    const outils = this.executeur.repartir(utilisateur);
    const vise = outils.find(({ outil }) => outil.nom === nom);
    if (vise && vise.manquants.length === 0) {
      return { contenu: `L’outil ${vise.outil.nom} est permis à cet utilisateur : utilise-le.`, erreur: true };
    }
    const sujet = typeof demande === 'string' && demande ? demande : '';
    const possibles = outils
      .filter(({ outil, manquants }) => outil.genre === 'consultation' && manquants.length === 0)
      .slice(0, 4)
      .map(({ outil }) => outil.titre.charAt(0).toLowerCase() + outil.titre.slice(1));
    let limite = limiteFonction(sujet);
    if (vise) limite = limiteDroit(vise.outil, vise.manquants);
    else if (nom === HORS_CHAMP) limite = limiteChamp(sujet, possibles);
    return { contenu: 'Explication affichée à l’utilisateur.', erreur: false, limite };
  }

  /** Derniers échanges, en texte : le modèle rappelle un outil s'il a besoin d'une donnée. */
  private async historique(conversationId: string): Promise<MessageTexte[]> {
    const recents = await this.prisma.messageAssistant.findMany({
      where: { conversationId, texte: { not: '' } },
      orderBy: { id: 'desc' },
      take: MESSAGES_RELUS,
    });
    return recents.reverse().map(({ role, texte }) => ({
      auteur: role === 'ASSISTANT' ? 'assistant' : 'utilisateur',
      texte,
    }));
  }

  capacites(utilisateur: UtilisateurAuthentifie): CapaciteDto[] {
    return this.executeur.repartir(utilisateur).map(({ outil, manquants }) => ({
      nom: outil.nom,
      titre: outil.titre,
      genre: outil.genre,
      droitsManquants: manquants,
    }));
  }

  /** Épinglées d'abord, puis les plus récentes. Rien n'expire : la liste se lit par pages. */
  async lister(utilisateur: UtilisateurAuthentifie, texte = '', page = 1): Promise<PageConversationsDto> {
    const contient = { contains: texte.trim(), mode: 'insensitive' as const };
    const trouvees = await this.prisma.conversationAssistant.findMany({
      where: {
        utilisateurId: utilisateur.id,
        ...(texte.trim() && { OR: [{ titre: contient }, { messages: { some: { ...AFFICHABLE, texte: contient } } }] }),
      },
      select: RESUME,
      orderBy: [{ epinglee: 'desc' }, { activeLe: 'desc' }, { id: 'asc' }],
      skip: (page - 1) * PAR_PAGE,
      take: PAR_PAGE + 1,
    });
    return { conversations: trouvees.slice(0, PAR_PAGE), suite: trouvees.length > PAR_PAGE };
  }

  /** Renommer ou épingler ne change pas la date : la conversation garde sa place. */
  async modifier(
    utilisateur: UtilisateurAuthentifie,
    id: string,
    { titre, epinglee }: ModifierConversationDto,
  ): Promise<ConversationResumeDto> {
    await this.trouver(utilisateur, id);
    return this.prisma.conversationAssistant.update({ where: { id }, data: { titre, epinglee }, select: RESUME });
  }

  /** Conversation affichable : questions et réponses, sans les suivis d'action. */
  async lire(utilisateur: UtilisateurAuthentifie, id: string): Promise<ConversationDto> {
    const { titre, activeLe, epinglee } = await this.trouver(utilisateur, id);
    const [messages, actions, elements] = await Promise.all([
      this.prisma.messageAssistant.findMany({
        where: { conversationId: id, texte: { not: '' }, ...AFFICHABLE },
        orderBy: { id: 'asc' },
      }),
      this.prisma.actionAssistant.findMany({ where: { conversationId: id }, orderBy: { creeeLe: 'asc' } }),
      this.elements.lister(id),
    ]);
    return {
      id,
      titre,
      activeLe,
      epinglee,
      messages: messages.map(({ role, texte, creeLe }) => ({ role, texte, creeLe })),
      actions: actions.map(versDto),
      elements,
    };
  }

  /** Action demandée par un élément interactif : la carte à confirmer, comme pour le modèle. */
  async preparer(utilisateur: UtilisateurAuthentifie, id: string, nom: string, bruts: unknown): Promise<ActionAssistantDto> {
    await this.trouver(utilisateur, id);
    const outil = this.executeur.trouver(nom, utilisateur);
    if (outil.genre !== 'action') throw new BadRequestException('Cette fonction n’est pas une action.');
    return this.actions.proposer(outil, bruts, id, utilisateur);
  }

  async supprimer(utilisateur: UtilisateurAuthentifie, id: string): Promise<void> {
    await this.trouver(utilisateur, id);
    this.enCours.get(id)?.abort();
    await this.prisma.conversationAssistant.delete({ where: { id } });
  }

  /** 404 aussi pour la conversation d'un autre : on ne dit pas qu'elle existe. */
  private async trouver(utilisateur: UtilisateurAuthentifie, id: string) {
    const conversation = await this.prisma.conversationAssistant.findFirst({
      where: { id, utilisateurId: utilisateur.id },
    });
    if (!conversation) throw new NotFoundException('Conversation introuvable.');
    return conversation;
  }
}
