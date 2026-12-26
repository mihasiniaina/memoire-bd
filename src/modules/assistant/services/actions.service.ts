import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { messageClient } from '../../../common/errors/message-client.js';
import { STORAGE_SETTINGS } from '../../../common/settings/storage.settings.js';
import { StatutActionAssistant, type ActionAssistant, type Prisma } from '../../../generated/prisma/client.js';
import { AuditContextService } from '../../../infrastructure/audit/audit-context.service.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import type { UtilisateurAuthentifie } from '../../auth/auth.types.js';
import type { Complement } from '../domain/complement.js';
import type { FichierRecu, OutilAction, Proposition } from '../domain/outil.js';
import type { ActionAssistantDto } from '../dtos/assistant.dto.js';
import { ExecuteurOutilsService } from './executeur-outils.service.js';

/** Les choix sont gardés avec la carte, pour les rouvrir avec « Modifier ». `fichier` : PDF à joindre, jamais gardé ici. */
type PropositionGardee = Proposition & { complement: Complement; fichier?: { libelle: string; tailleMax: number } };

const REMPLACEE = 'Remplacée par une nouvelle proposition.';
const VALIDITE_MS = 10 * 60 * 1000;
const { EN_ATTENTE, EN_COURS, EXECUTEE, ANNULEE, ECHOUEE } = StatutActionAssistant;

/** Actions proposées : enregistrées, puis exécutées seulement si l'utilisateur confirme. */
@Injectable()
export class ActionsService {
  private readonly logger = new Logger(ActionsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly executeur: ExecuteurOutilsService,
    private readonly audit: AuditContextService,
  ) {}

  /** Enregistre la proposition. Aucune table métier n'est touchée. */
  async proposer(
    outil: OutilAction<never>,
    complement: Complement,
    conversationId: string,
    utilisateur: UtilisateurAuthentifie,
  ): Promise<ActionAssistantDto> {
    const arguments_ = await this.executeur.valider(outil, complement.valeurs, utilisateur);
    const proposition: PropositionGardee = {
      ...(await outil.preparer(arguments_, { utilisateur })),
      complement,
      ...(outil.fichier && { fichier: { ...outil.fichier, tailleMax: STORAGE_SETTINGS.maxPdfSize } }),
    };
    const enregistrer = this.prisma.actionAssistant.create({
      data: {
        conversationId,
        outil: outil.nom,
        arguments: complement.valeurs,
        proposition: proposition as unknown as Prisma.InputJsonValue,
        expireLe: new Date(Date.now() + VALIDITE_MS),
      },
    });
    const lignes = proposition.lignes.map(({ champ, avant, apres }) => `${champ} : ${avant ? `${avant} → ` : ''}${apres ?? '—'}`);
    const texte = `Proposition « ${proposition.titre} » affichée, à confirmer par l’utilisateur. ${lignes.join(' ; ')}`;
    const [action] = await this.prisma.$transaction([enregistrer, this.suivre(conversationId, texte)]);
    return versDto(action);
  }

  /** Remplace une proposition par une autre : l'ancienne ne peut plus être confirmée, même expirée. */
  async remplacer(id: string, utilisateur: UtilisateurAuthentifie): Promise<void> {
    const mienne = { id, conversation: { utilisateurId: utilisateur.id } };
    const { count } = await this.prisma.actionAssistant.updateMany({
      where: { ...mienne, statut: EN_ATTENTE }, data: { statut: ANNULEE, decideeLe: new Date(), resultat: REMPLACEE },
    });
    const action = await this.prisma.actionAssistant.findFirst({ where: mienne });
    if (!action) throw new NotFoundException('Action introuvable.');
    if (count === 0 && (action.statut === EXECUTEE || action.statut === EN_COURS)) {
      throw new ConflictException('Cette action a déjà été faite : elle ne peut plus être modifiée ici.');
    }
    if (count > 0) await this.cloturer(action, ANNULEE, REMPLACEE);
  }

  /**
   * Exécute l'action une seule fois, avec les droits que l'utilisateur a maintenant.
   *
   * @throws BadRequestException si le PDF attendu manque ou n'en est pas un : la carte reste à confirmer.
   */
  async confirmer(id: string, utilisateur: UtilisateurAuthentifie, recu?: FichierRecu): Promise<ActionAssistantDto> {
    const fichier = await this.controlerFichier(id, utilisateur, recu);
    const action = await this.reserver(id, utilisateur, EN_COURS);
    try {
      const outil = this.executeur.trouver(action.outil, utilisateur) as OutilAction<never>;
      const arguments_ = await this.executeur.valider(outil, action.arguments, utilisateur);
      const affichee = action.proposition as unknown as Proposition;
      // On exécute ce que l'utilisateur a lu : si la situation a changé, on refuse.
      const actuelle = await outil.preparer(arguments_, { utilisateur });
      if (empreinte(actuelle) !== empreinte(affichee)) {
        throw new ConflictException(
          'Les données ont changé depuis la proposition. Rien n’a été fait : refaites la demande.',
        );
      }
      this.audit.setAction(`${outil.libelleJournal} (assistant)`);
      const version = affichee.version ? new Date(affichee.version) : undefined;
      const resultat = await outil.executer(arguments_, { utilisateur, fichier }, version);
      return await this.cloturer(action, EXECUTEE, resultat);
    } catch (erreur) {
      this.logger.warn(`Action ${action.outil} échouée : ${erreur instanceof Error ? erreur.name : 'erreur'}`);
      return this.cloturer(action, ECHOUEE, messageClient(erreur));
    }
  }

  async annuler(id: string, utilisateur: UtilisateurAuthentifie): Promise<ActionAssistantDto> {
    const action = await this.reserver(id, utilisateur, ANNULEE);
    return this.cloturer(action, ANNULEE, 'Annulée par l’utilisateur.');
  }

  /** Avant de réserver l'action. Un fichier que l'action n'attend pas est ignoré. */
  private async controlerFichier(id: string, utilisateur: UtilisateurAuthentifie, recu?: FichierRecu): Promise<FichierRecu | undefined> {
    const action = await this.prisma.actionAssistant.findFirst({
      where: { id, conversation: { utilisateurId: utilisateur.id }, statut: EN_ATTENTE },
      select: { proposition: true },
    });
    const attendu = (action?.proposition as unknown as PropositionGardee | undefined)?.fichier;
    if (!attendu) return undefined;
    if (!recu) throw new BadRequestException('Choisissez le PDF pour confirmer.');
    if (recu.buffer.subarray(0, 5).toString('latin1') !== '%PDF-') {
      throw new BadRequestException('Ce fichier n’est pas un PDF. Choisissez un autre fichier.');
    }
    return recu;
  }

  /** Changement de statut atomique : un double clic ne peut pas exécuter deux fois. */
  private async reserver(
    id: string,
    utilisateur: UtilisateurAuthentifie,
    statut: StatutActionAssistant,
  ): Promise<ActionAssistant> {
    const maintenant = new Date();
    const mienne = { id, conversation: { utilisateurId: utilisateur.id } };
    const { count } = await this.prisma.actionAssistant.updateMany({
      where: { ...mienne, statut: EN_ATTENTE, expireLe: { gt: maintenant } },
      data: { statut, decideeLe: maintenant },
    });
    const action = await this.prisma.actionAssistant.findFirst({ where: mienne });
    if (!action) throw new NotFoundException('Action introuvable.');
    if (count === 0) throw new ConflictException('Cette action a expiré ou a déjà été traitée.');
    return action;
  }

  /** Enregistre le résultat et l'écrit dans la conversation, pour que le modèle le connaisse. */
  private async cloturer(
    { id, conversationId, proposition }: ActionAssistant,
    statut: StatutActionAssistant,
    resultat: string,
  ): Promise<ActionAssistantDto> {
    const { titre } = proposition as unknown as Proposition;
    const texte = `Action « ${titre} » : ${statut}. ${resultat}`;
    const [action] = await this.prisma.$transaction([
      this.prisma.actionAssistant.update({ where: { id }, data: { statut, resultat } }),
      this.suivre(conversationId, texte),
    ]);
    return versDto(action);
  }

  /** Message lu par le modèle seulement : l'écran, lui, affiche la carte. */
  private suivre(conversationId: string, texte: string) {
    return this.prisma.messageAssistant.create({
      data: { conversationId, role: 'UTILISATEUR', texte: `[Suivi de l’application] ${texte}` },
    });
  }
}

/** Texte comparable : PostgreSQL range les clés d'un JSON dans un autre ordre. */
const empreinte = ({ titre, lignes, version }: Proposition): string =>
  JSON.stringify([titre, version ?? null, lignes.map((l) => [l.champ, l.avant ?? null, l.apres])]);

/** Action telle que la carte de confirmation l'affiche. */
export function versDto(action: ActionAssistant): ActionAssistantDto {
  const { titre, lignes, complement, fichier } = action.proposition as unknown as PropositionGardee;
  const { id, statut, resultat, expireLe, creeeLe } = action;
  return { id, titre, lignes, complement, ...(fichier && { fichier }), statut, resultat, expireLe, creeLe: creeeLe };
}
