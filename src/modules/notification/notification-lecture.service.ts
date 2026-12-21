import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, StatutNotification } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infrastructure/prisma/prisma.service.js';
import type { NotificationDto, PageNotificationsDto } from './dtos/notification.dto.js';

const SELECTION = {
  statut: true,
  lueLe: true,
  notification: {
    select: {
      id: true,
      type: true,
      action: true,
      niveau: true,
      ressourceType: true,
      ressourceId: true,
      cliquable: true,
      titre: true,
      message: true,
      payload: true,
      creeeLe: true,
      acteur: { select: { nom: true } },
    },
  },
} as const;

type Ligne = Prisma.NotificationDestinataireGetPayload<{ select: typeof SELECTION }>;

/** Lecture et marquage des notifications de l'utilisateur connecté. */
@Injectable()
export class NotificationLectureService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Page des notifications, de la plus récente à la plus ancienne. Pagination
   * par curseur (id) : stable même quand de nouvelles notifications arrivent
   * pendant la lecture, contrairement à un décalage.
   */
  async lister(
    utilisateurId: number,
    filtre: { statut?: StatutNotification; curseur?: string; taille: number },
  ): Promise<PageNotificationsDto> {
    const lignes = await this.prisma.notificationDestinataire.findMany({
      where: {
        utilisateurId,
        ...(filtre.statut === undefined ? {} : { statut: filtre.statut }),
        ...(filtre.curseur === undefined
          ? {}
          : { notificationId: { lt: BigInt(filtre.curseur) } }),
      },
      select: SELECTION,
      orderBy: { notificationId: 'desc' },
      take: filtre.taille + 1,
    });
    const suite = lignes.length > filtre.taille;
    const page = lignes.slice(0, filtre.taille).map(versDto);
    return {
      notifications: page,
      curseurSuivant: suite ? (page.at(-1)?.id ?? null) : null,
    };
  }

  /** Compte les notifications non lues de l'utilisateur. */
  async compterNonLues(utilisateurId: number): Promise<number> {
    return this.prisma.notificationDestinataire.count({
      where: { utilisateurId, statut: StatutNotification.NON_LUE },
    });
  }

  /** Clic sur une notification : passe à LUE. Idempotent. */
  async marquerLue(utilisateurId: number, notificationId: string): Promise<void> {
    const ligne = await this.prisma.notificationDestinataire.findUnique({
      where: {
        notificationId_utilisateurId: {
          notificationId: BigInt(notificationId),
          utilisateurId,
        },
      },
      select: { statut: true },
    });
    // 404 aussi pour la notification d'un autre : ne révèle pas son existence.
    if (ligne === null) throw new NotFoundException('Notification introuvable.');
    if (ligne.statut === StatutNotification.LUE) return;
    await this.prisma.notificationDestinataire.updateMany({
      where: {
        notificationId: BigInt(notificationId),
        utilisateurId,
        statut: StatutNotification.NON_LUE,
      },
      data: { statut: StatutNotification.LUE, lueLe: new Date() },
    });
  }

  /**
   * Ouverture du panneau : seules les notifications non cliquables affichées
   * passent à LUE (elles n'ont pas de clic qui le ferait). Les cliquables
   * restent NON_LUE jusqu'au clic.
   */
  async marquerNonCliquablesAffichees(utilisateurId: number, ids: string[]): Promise<number> {
    const { count } = await this.prisma.notificationDestinataire.updateMany({
      where: {
        utilisateurId,
        statut: StatutNotification.NON_LUE,
        notificationId: { in: ids.map((id) => BigInt(id)) },
        notification: { cliquable: false },
      },
      data: { statut: StatutNotification.LUE, lueLe: new Date() },
    });
    return count;
  }
}

/** Convertit une ligne destinataire et sa notification en DTO (identifiant BIGINT en texte). */
function versDto({ statut, lueLe, notification: n }: Ligne): NotificationDto {
  return {
    id: n.id.toString(),
    type: n.type,
    action: n.action,
    niveau: n.niveau,
    ressourceType: n.ressourceType,
    ressourceId: n.ressourceId,
    cliquable: n.cliquable,
    titre: n.titre,
    message: n.message,
    payload: (n.payload ?? {}) as Record<string, unknown>,
    acteurNom: n.acteur?.nom ?? null,
    creeeLe: n.creeeLe.toISOString(),
    statut,
    lueLe: lueLe?.toISOString() ?? null,
  };
}
