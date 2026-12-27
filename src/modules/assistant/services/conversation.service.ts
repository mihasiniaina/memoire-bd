import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { dateAujourdhuiAntananarivo } from '../../../common/date.util.js';
import { messageClient } from '../../../common/errors/message-client.js';
import type { MessageAssistant, Prisma } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import type { UtilisateurAuthentifie } from '../../auth/auth.types.js';
import {
  COMPLETER_DEMANDE, PREPARER_ACTION, estIncomplet, garderValeurs, lireDemande, parametresDe, preparerAction, texteDemande, texteReponse, type Complement,
  type TypeChamp, type Valeurs,
} from '../domain/complement.js';
import { annonceUneAction, DEJA_AFFICHEE, etatReel, imiteUnSuivi } from '../domain/annonce.js';
import { redigerConsigne } from '../domain/consigne.js';
import { lireDocument, texteDocument, type DocumentAffiche } from '../domain/document.js';
import { CREER_ELEMENT, type DonneesConnues } from '../domain/element.js';
import { ErreurAssistant, type CodeErreur, type ErreurLisible } from '../domain/erreurs.js';
import { HORS_CHAMP, SIGNALER_LIMITE, limiteChamp, limiteDroit, limiteFonction, limiteReservee, type Limite } from '../domain/limite.js';
import type { Outil, OutilAction, OutilConsultation } from '../domain/outil.js';
import { DEMANDER_PRECISION, lirePrecisions, texteDesPrecisions, type Precision } from '../domain/precision.js';
import type { ActionAssistantDto, CapaciteDto, ConversationDto, ConversationResumeDto, ElementResumeDto, MessageAssistantDto, ModifierConversationDto, PageConversationsDto, PropositionDto } from '../dtos/assistant.dto.js';
import {
  ModeleLangage,
  type AppelOutil,
  type DemandeModele,
  type MessageTexte,
  type ResultatOutil,
} from '../modele/modele.port.js';
import { ActionsService, versDto } from './actions.service.js';
import { ComplementsService } from './complements.service.js';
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
  | { type: 'complement'; complement: Complement }
  | { type: 'document'; document: DocumentAffiche }
  | ({ type: 'limite' } & Limite)
  | ({ type: 'erreur'; code: CodeErreur } & ErreurLisible)
  | { type: 'fin' };

const UNE_PAR_UNE = 'Cette décision est définitive : je les prépare une par une.';
const AFFICHE = 'Moyens de compléter affichés à l’utilisateur.';
const AFFICHE_DOCUMENT = 'Affiché à l’utilisateur avec ses boutons.';
const PAR_PAGE = 30;
const RESUME = { id: true, titre: true, activeLe: true, epinglee: true } as const;
/** Messages montrés à l'écran : pas les suivis d'action écrits par l'application. */
const AFFICHABLE = { OR: [{ saisi: true }, { role: 'ASSISTANT' as const }] };

/** Champs qui désignent une personne, un prestataire ou une attestation. */
const DESIGNE: readonly TypeChamp[] = ['personne', 'prestataire', 'attestation'];

/** Nom cherché par le modèle pour cette réponse, s'il n'y en a qu'un. */
type NomsCherches = Partial<Record<'personne' | 'prestataire', string>>;
function nomsCherches(etapes: DemandeModele['etapes']): NomsCherches {
  const appels = etapes.flatMap(({ resultats }) => resultats.map(({ appel }) => appel));
  const seul = (outil: string, parametre: string) => {
    const noms = new Set(appels.filter(({ nom }) => nom === outil).map(({ arguments: bruts }) => (bruts as Record<string, unknown> | null)?.[parametre]));
    const [nom] = noms;
    return noms.size === 1 && typeof nom === 'string' && nom.trim() ? nom.trim() : undefined;
  };
  return { personne: seul('rechercher_personnes', 'recherche'), prestataire: seul('rechercher_prestataires', 'nom') };
}

/** Demande complétée à l'écran, après vérification. */
export interface DemandeComplete {
  outil: Outil;
  complement: Complement;
}
const enJson = (complement?: Complement | DocumentAffiche) => complement as unknown as Prisma.InputJsonValue | undefined;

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
    private readonly complements: ComplementsService,
  ) {}

  /**
   * Réserve la conversation, puis enregistre la question. Lève avant tout envoi.
   * L'appelant enchaîne avec `repondre`, qui libère la conversation.
   */
  async ouvrir(
    utilisateur: UtilisateurAuthentifie,
    question: string,
    conversationId?: string,
    complement?: Complement,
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
          data: { conversationId: id, role: 'UTILISATEUR', saisi: true, texte: question, complement: enJson(complement) },
        });
      }
      await this.prisma.conversationAssistant.update({ where: { id }, data: { activeLe: new Date() } });
      return id;
    } catch (erreur) {
      this.enCours.delete(id);
      throw erreur;
    }
  }

  /**
   * Vérifie les choix faits à l'écran, puis réserve la conversation comme pour une question.
   * `remplace` : proposition que ces choix remplacent.
   */
  async completer(
    utilisateur: UtilisateurAuthentifie, conversationId: string, nom: string, bruts: unknown, remplace?: string,
  ): Promise<{ id: string; complete: DemandeComplete }> {
    const outil = this.executeur.trouver(nom, utilisateur);
    const complement = await this.complements.verifier(outil, garderValeurs(bruts, outil), utilisateur);
    if (remplace) await this.actions.remplacer(remplace, utilisateur);
    const id = await this.ouvrir(utilisateur, texteReponse(complement), conversationId, { ...complement, demandes: [], erreurs: undefined, recherches: {}, actuels: undefined });
    return { id, complete: { outil, complement } };
  }

  /** Refus parmi les valeurs déjà choisies, sans rien écrire dans la conversation. */
  async controler(utilisateur: UtilisateurAuthentifie, nom: string, bruts: unknown): Promise<{ erreurs: Record<string, string> }> {
    const outil = this.executeur.trouver(nom, utilisateur);
    return { erreurs: await this.complements.controler(outil, garderValeurs(bruts, outil), utilisateur) };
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
    { elementOuvert, complete }: { elementOuvert?: string; complete?: DemandeComplete } = {},
  ): Promise<void> {
    const suppression = this.enCours.get(conversationId) ?? new AbortController();
    this.enCours.set(conversationId, suppression);
    const signal = AbortSignal.any([fermeture, suppression.signal]);
    // Date du début : relue, la réponse reste avant les cartes affichées pendant qu'elle s'écrivait.
    const creeLe = new Date();
    const bilan = { texte: '', jetonsEntree: 0, jetonsSortie: 0 };
    let demandee: Complement | undefined;
    const documents: DocumentAffiche[] = [];
    try {
      if (complete?.outil.genre === 'action') {
        // Tout est choisi : la carte s'affiche sans appeler le modèle.
        const { outil, complement } = complete;
        if (complement.demandes.length > 0) {
          // La fiche vient d'être choisie : l'écran montre ses valeurs et demande ce qui change.
          demandee = complement;
          emettre({ type: 'complement', complement });
          return;
        }
        emettre({ type: 'action', action: await this.actions.proposer(outil, complement, conversationId, utilisateur) });
        return;
      }
      const outils = this.executeur.repartir(utilisateur);
      const permis = outils.filter(({ manquants }) => manquants.length === 0).map(({ outil }) => outil);
      const interdits = outils.filter(({ manquants }) => manquants.length > 0).map(({ outil }) => outil.nom);
      const lectures = permis.filter((outil) => outil.genre === 'consultation');
      const preparation = preparerAction(permis.filter((outil) => outil.genre === 'action'));
      const demande: DemandeModele = {
        consigne: redigerConsigne(utilisateur.nom, dateAujourdhuiAntananarivo(), interdits),
        outils: [...lectures, ...(preparation ? [preparation] : []), COMPLETER_DEMANDE, DEMANDER_PRECISION, SIGNALER_LIMITE, CREER_ELEMENT],
        messages: await this.historique(conversationId),
        etapes: [],
      };
      /** Ce que l'utilisateur a écrit lui-même peut figurer dans un élément. */
      const dits = demande.messages.filter(({ auteur }) => auteur === 'utilisateur').map(({ texte }) => texte).join('\n');
      const lus: string[] = [];
      if (elementOuvert) {
        const { titre, html } = await this.elements.lire(elementOuvert, utilisateur, conversationId);
        demande.messages.at(-1)!.texte += `\n\n[Élément ouvert à l’écran : « ${titre} »]\n${html}`;
      }
      if (complete) {
        // Lu ici, avec les valeurs choisies : le modèle n'a rien à deviner, et un appel de moins.
        const { complement } = complete;
        const outil = complete.outil as OutilConsultation<never>;
        const valeurs = { ...outil.defauts, ...complement.valeurs };
        if (outil.document) {
          const document = await this.montrer(outil, valeurs, utilisateur);
          documents.push(document);
          emettre({ type: 'document', document });
          return;
        }
        emettre({ type: 'outil', nom: outil.nom });
        const { contenu, erreur } = await this.lireDonnees(outil, valeurs, utilisateur);
        if (!erreur) lus.push(contenu);
        demande.messages.at(-1)!.texte += `\n\n[Données lues par l’application avec ${outil.nom}]\n${contenu}`;
      }
      let montre = false;
      const carte = await this.actions.derniere(conversationId);

      for (let etape = 0; etape < ETAPES_MAXIMUM; etape++) {
        signal.throwIfAborted();
        let debut = true;
        const ecrire = (morceau: string) => {
          if (!morceau) return;
          const texte = debut && bilan.texte ? `\n\n${morceau}` : morceau;
          debut = false;
          bilan.texte += texte;
          emettre({ type: 'texte', texte });
        };
        let dit = '';
        let ecrit = 0;
        const reponse = await this.modele.generer(
          demande,
          (morceau) => {
            dit += morceau;
            // Une fausse annonce ne doit pas s'afficher, même un instant : un crochet, ou tout si une carte attend, est relu avant.
            const sur = carte.attend ? 0 : dit.indexOf('[');
            const fin = sur < 0 ? dit.length : sur;
            ecrire(dit.slice(ecrit, fin));
            ecrit = Math.max(ecrit, fin);
          },
          signal,
        );
        const fausse = imiteUnSuivi(dit) || (carte.attend && lus.length === 0 && annonceUneAction(dit));
        if (!fausse) ecrire(dit.slice(ecrit));
        else if (reponse.appels.length === 0) {
          debut = true;
          ecrire(etatReel(carte.action));
        }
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
        /** Une décision définitive attend déjà : les suivantes ne sont pas préparées. */
        let decision = false;
        for (const appel of reponse.appels) {
          const definitive = this.estDefinitive(appel);
          if (decision && definitive) continue;
          const { limite, action, element, document, precisions, complement, rappel, ...resultat } = await this.appeler(appel, conversationId, utilisateur, { lus, dits }, nomsCherches(demande.etapes));
          resultats.push({ appel, ...resultat });
          if (definitive && (action || complement || rappel)) {
            decision = true;
            if (reponse.appels.filter((autre) => this.estDefinitive(autre)).length > 1) {
              emettre({ type: 'texte', texte: bilan.texte ? `\n\n${UNE_PAR_UNE}` : UNE_PAR_UNE });
              bilan.texte = joindre(bilan.texte, UNE_PAR_UNE);
            }
          }
          if (action) {
            attendReponse = true;
            emettre({ type: 'action', action });
          }
          if (rappel) {
            expliques++;
            emettre({ type: 'texte', texte: bilan.texte ? `\n\n${rappel}` : rappel });
            bilan.texte = joindre(bilan.texte, rappel);
          }
          if (element) {
            expliques++;
            // Écrit dans la conversation : fermé, l'élément n'est plus envoyé au modèle, qui doit savoir qu'il existe.
            const annonce = `« ${element.titre} » est ouvert à côté de la conversation.`;
            emettre({ type: 'texte', texte: bilan.texte ? `\n\n${annonce}` : annonce });
            bilan.texte = joindre(bilan.texte, annonce);
            emettre({ type: 'element', element });
          }
          if (document) {
            expliques++;
            documents.push(document);
            emettre({ type: 'document', document });
          }
          if (precisions) {
            attendReponse = true;
            emettre({ type: 'precision', questions: precisions });
            bilan.texte = joindre(bilan.texte, texteDesPrecisions(precisions));
          }
          // Un seul à la fois : la réponse au premier relance la conversation.
          if (complement && !demandee) {
            attendReponse = true;
            demandee = complement;
            emettre({ type: 'complement', complement });
          }
          if (limite) {
            expliques++;
            emettre({ type: 'limite', ...limite });
            bilan.texte = joindre(bilan.texte, `${limite.titre}. ${limite.message}`);
          }
          if (limite || element || document || rappel) montre = true;
          else if (!attendReponse) emettre({ type: 'outil', nom: appel.nom });
        }
        // La suite dépend de l'utilisateur.
        if (attendReponse) return;
        // Tout est expliqué à l'écran : inutile de dépenser un appel de plus.
        if (expliques === reponse.appels.length) return;
        demande.etapes.push({ brut: reponse.brut, resultats });
        lus.push(...resultats.filter(({ erreur }) => !erreur).map(({ contenu }) => contenu));
      }
      throw new ErreurAssistant('TROP_ETAPES');
    } catch (erreur) {
      // Conversation supprimée pendant la réponse : il n'y a plus personne à prévenir.
      if (!suppression.signal.aborted) throw erreur;
    } finally {
      try {
        // Même interrompue, une réponse commencée est gardée.
        if (!suppression.signal.aborted && (bilan.texte || bilan.jetonsSortie || demandee)) {
          if (demandee) bilan.texte = joindre(bilan.texte, texteDemande(demandee));
          await this.prisma.messageAssistant.create({ data: { conversationId, role: 'ASSISTANT', ...bilan, creeLe, complement: enJson(demandee) } });
        }
        // Écrits après le texte qui les annonce : la relecture suit l'ordre des identifiants. Seule la référence est gardée.
        if (!suppression.signal.aborted && documents.length > 0) {
          await this.prisma.messageAssistant.createMany({
            data: documents.map((document) => ({ conversationId, role: 'ASSISTANT', texte: texteDocument(document), complement: enJson(document) })),
          });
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
    connus: DonneesConnues,
    cherches: NomsCherches,
  ): Promise<{ contenu: string; erreur: boolean; limite?: Limite; action?: ActionAssistantDto; element?: ElementResumeDto; precisions?: Precision[]; complement?: Complement; document?: DocumentAffiche; rappel?: string }> {
    if (nom === SIGNALER_LIMITE.nom) return this.signaler(bruts, utilisateur);
    if (nom === DEMANDER_PRECISION.nom) {
      const precisions = lirePrecisions(bruts);
      return precisions
        ? { contenu: 'Questions affichées à l’utilisateur.', erreur: false, precisions }
        : { contenu: 'Questions refusées : 1 à 3 questions, chacune avec au moins 2 choix différents.', erreur: true };
    }
    try {
      if (nom === CREER_ELEMENT.nom) {
        return { contenu: 'Élément ouvert à côté de la conversation.', erreur: false, element: await this.elements.creer(conversationId, bruts, connus) };
      }
      if (nom === COMPLETER_DEMANDE.nom || nom === PREPARER_ACTION) return await this.completerDemande(bruts, conversationId, utilisateur, cherches);
      const outil = this.executeur.trouver(nom, utilisateur);
      if (estIncomplet(outil, bruts)) {
        const complement = await this.complements.demander(outil, garderValeurs(bruts, outil), [], utilisateur);
        if (complement.demandes.length > 0) return { contenu: AFFICHE, erreur: false, complement };
      }
      if (outil.genre === 'action') return await this.preparerOuDemander(outil, garderValeurs(bruts, outil), conversationId, utilisateur);
      if (outil.document) {
        return { contenu: AFFICHE_DOCUMENT, erreur: false, document: await this.montrer(outil, bruts, utilisateur) };
      }
      return await this.lireDonnees(outil, bruts, utilisateur);
    } catch (erreur) {
      const message = messageClient(erreur);
      return {
        contenu: message,
        erreur: true,
        ...(erreur instanceof ForbiddenException && { limite: { titre: 'Accès refusé', message } }),
      };
    }
  }

  /** @throws HttpException si l'outil n'existe pas ou n'est pas permis. */
  private async completerDemande(bruts: unknown, conversationId: string, utilisateur: UtilisateurAuthentifie, cherches: NomsCherches) {
    const { outil: nom, valeurs: brutes, demander } = lireDemande(bruts);
    const outil = this.executeur.trouver(nom, utilisateur);
    const valeurs = garderValeurs(brutes, outil);
    if (outil.genre === 'action') return this.preparerOuDemander(outil, valeurs, conversationId, utilisateur);
    // « Rabe » vient d'être cherché, puis oublié par le modèle : l'utilisateur ne doit pas l'écrire deux fois.
    for (const { nom: champ, type, facultatif } of outil.champs) {
      const cherche = type === 'personne' || type === 'prestataire' ? cherches[type] : undefined;
      if (cherche && !(champ in valeurs) && (!facultatif || demander.includes(champ))) valeurs[champ] = cherche;
    }
    // « Qui travaille au service Paie ? » suffit : on ne propose pas d'autres filtres, seulement de dire de qui il s'agit.
    const utiles = Object.keys(valeurs).length === 0 ? demander : demander.filter((voulu) => outil.champs.some(({ nom: champ, type }) => champ === voulu && DESIGNE.includes(type)));
    let complement = await this.complements.demander(outil, valeurs, utiles, utilisateur);
    // « Cherche un prestataire » : rien n'est dit et rien n'est obligatoire. On propose alors tous les choix.
    if (complement.demandes.length + Object.keys(valeurs).length === 0) {
      complement = await this.complements.demander(outil, valeurs, outil.champs.flatMap(parametresDe), utilisateur);
    }
    if (complement.demandes.length > 0) return { contenu: AFFICHE, erreur: false, complement };
    if (outil.document) return { contenu: AFFICHE_DOCUMENT, erreur: false, document: await this.montrer(outil, complement.valeurs, utilisateur) };
    // Les identifiants trouvés remplacent les noms : sans eux, le modèle rappellerait l'outil avec un nom.
    return { contenu: `Rien ne manque : appelle ${nom} avec ${JSON.stringify(complement.valeurs)}.`, erreur: true };
  }

  /**
   * La carte à confirmer si tout est connu, sinon les moyens de donner ce qui manque.
   * `rappeler` : à « oui, confirme », le modèle refait parfois la même carte ; on renvoie alors à celle qui attend.
   */
  private async preparerOuDemander(
    outil: OutilAction<never>, valeurs: Valeurs, conversationId: string, utilisateur: UtilisateurAuthentifie, rappeler = true,
  ): Promise<{ contenu: string; erreur: boolean; action?: ActionAssistantDto; complement?: Complement; rappel?: string }> {
    const complement = await this.complements.demander(outil, valeurs, [], utilisateur);
    if (complement.demandes.length > 0) return { contenu: AFFICHE, erreur: false, complement };
    if (rappeler && (await this.actions.dejaProposee(conversationId, outil.nom, complement.valeurs))) {
      return { contenu: DEJA_AFFICHEE, erreur: false, rappel: DEJA_AFFICHEE };
    }
    const action = await this.actions.proposer(outil, complement, conversationId, utilisateur);
    return { contenu: 'Proposition affichée à l’utilisateur.', erreur: false, action };
  }

  /** Le modèle peut demander dix décisions d'un coup ; chacune doit être lue. Un outil inconnu ou interdit est refusé plus loin. */
  private estDefinitive({ nom, arguments: bruts }: AppelOutil): boolean {
    return this.executeur.estDefinitive(nom === PREPARER_ACTION ? lireDemande(bruts).outil : nom);
  }

  /** @throws HttpException si le document n'existe pas. La page le lit ensuite elle-même. */
  private async montrer(outil: OutilConsultation<never>, bruts: unknown, utilisateur: UtilisateurAuthentifie): Promise<DocumentAffiche> {
    const arguments_ = await this.executeur.valider(outil, bruts, utilisateur);
    await outil.executer(arguments_, { utilisateur });
    return outil.document!(arguments_);
  }

  /** Un échec est rendu au modèle, qui l'explique. Un droit manquant remonte à l'appelant. */
  private async lireDonnees(outil: OutilConsultation<never>, bruts: unknown, utilisateur: UtilisateurAuthentifie) {
    try {
      const arguments_ = await this.executeur.valider(outil, bruts, utilisateur);
      const contenu = JSON.stringify(await outil.executer(arguments_, { utilisateur }));
      return contenu.length > RESULTAT_LONGUEUR_MAX
        ? { contenu: 'Résultat trop long : précise la recherche.', erreur: true }
        : { contenu, erreur: false };
    } catch (erreur) {
      if (erreur instanceof ForbiddenException) throw erreur;
      return { contenu: messageClient(erreur), erreur: true };
    }
  }

  /** Vérifie la raison donnée par le modèle : il ne peut pas inventer un refus. */
  private signaler(bruts: unknown, utilisateur: UtilisateurAuthentifie) {
    const { outil: nom, demande } = (bruts ?? {}) as { outil?: unknown; demande?: unknown };
    const outils = this.executeur.repartir(utilisateur);
    const vise = outils.find(({ outil }) => outil.nom === nom);
    if (vise && vise.manquants.length === 0) {
      const comment = vise.outil.genre === 'action' ? `appelle ${PREPARER_ACTION}` : 'utilise-le';
      return { contenu: `${vise.outil.nom} est permis à cet utilisateur : ${comment}.`, erreur: true };
    }
    const reservee = limiteReservee(nom, utilisateur.permissions);
    if (reservee) return { contenu: 'Explication affichée à l’utilisateur.', erreur: false, limite: reservee };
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
      messages: messages.map(versMessage),
      actions: actions.map(versDto),
      elements,
    };
  }

  /** Action demandée par un élément interactif : la carte à confirmer ou les moyens de compléter, comme pour le modèle. */
  async preparer(utilisateur: UtilisateurAuthentifie, id: string, nom: string, bruts: unknown): Promise<PropositionDto> {
    await this.trouver(utilisateur, id);
    const outil = this.executeur.trouver(nom, utilisateur);
    if (outil.genre !== 'action') throw new BadRequestException('Cette fonction n’est pas une action.');
    if (this.enCours.has(id)) throw new ConflictException('L’assistant répond déjà dans cette conversation.');
    const { action, complement } = await this.preparerOuDemander(outil, garderValeurs(bruts, outil), id, utilisateur, false);
    if (complement) {
      await this.prisma.messageAssistant.create({
        data: { conversationId: id, role: 'ASSISTANT', texte: texteDemande(complement), complement: enJson(complement) },
      });
    }
    return { action, complement };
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

const joindre = (debut: string, suite: string) => (debut ? `${debut}\n\n${suite}` : suite);

/** La trace écrite pour le modèle est retirée : l'écran affiche à la place les moyens de compléter, ou le document. */
function versMessage({ role, texte, creeLe, complement: brut }: MessageAssistant): MessageAssistantDto {
  const document = lireDocument(brut);
  if (document) return { role, texte: '', creeLe, complement: null, document };
  const complement = brut as unknown as Complement | null;
  const trace = complement && role === 'ASSISTANT' ? texteDemande(complement) : '';
  return { role, texte: texte.slice(0, texte.length - (texte.endsWith(trace) ? trace.length : 0)).trimEnd(), creeLe, complement, document };
}
