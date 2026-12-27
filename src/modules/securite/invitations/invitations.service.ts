import {
  Logger,
  BadGatewayException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { InvitationModel } from '../../../generated/prisma/models.js';
import {
  StatutInvitation,
} from '../../../generated/prisma/enums.js';
import { env } from '../../../common/settings/env.validator.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import {
  KeycloakAdminError,
  KeycloakAdminService,
} from '../../auth/keycloak/keycloak-admin.service.js';
import type { InvitationResponseDto } from './dtos/invitation.dto.js';
import { NotificationService } from '../../notification/notification.service.js';

const ACTIONS_INVITATION = [
  'VERIFY_EMAIL',
  'UPDATE_PROFILE',
  'UPDATE_PASSWORD',
] as const;

const STATUTS_RENVOYABLES: readonly StatutInvitation[] = [
  StatutInvitation.EN_ATTENTE,
  StatutInvitation.ENVOYEE,
  StatutInvitation.EXPIREE,
  StatutInvitation.ECHEC,
];

/** Données nécessaires à la création d'une invitation. */
export interface ParametresInvitation {
  utilisateurId: number;
  email: string;
  keycloakId: string;
  creeeParId?: number;
}

/** Filtres de la liste des invitations. */
export interface FiltresInvitations {
  statut?: StatutInvitation;
  email?: string;
}

/** Gestion des invitations : trace locale et envoi de l'e-mail d'actions par Keycloak. */
@Injectable()
export class InvitationsService {
  private readonly logger = new Logger(InvitationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly keycloak: KeycloakAdminService,
    private readonly notifications: NotificationService,
  ) {}

  /**
   * Crée la trace locale puis demande à Keycloak d'envoyer l'e-mail d'actions.
   * Un échec d'envoi n'est pas levé ici : l'invitation reste consultable et
   * peut être renvoyée par un administrateur.
   */
  async envoyer(
    parametres: ParametresInvitation,
  ): Promise<InvitationModel> {
    const invitation = await this.prisma.invitation.create({
      data: {
        email: parametres.email,
        keycloakId: parametres.keycloakId,
        utilisateurId: parametres.utilisateurId,
        createdBy: parametres.creeeParId,
        expireLe: this.prochaineExpiration(),
        statut: StatutInvitation.EN_ATTENTE,
      },
    });
    return this.tenterEnvoi(invitation);
  }

  /**
   * Liste les invitations, les plus récentes d'abord. Marque d'abord comme expirées
   * celles dont la date est dépassée.
   *
   * @param filtres - Statut exact et recherche partielle sur l'e-mail (insensible à la casse).
   */
  async lister(filtres: FiltresInvitations = {}): Promise<InvitationResponseDto[]> {
    await this.marquerExpirees();
    const invitations = await this.prisma.invitation.findMany({
      where: {
        statut: filtres.statut,
        email:
          filtres.email === undefined
            ? undefined
            : { contains: filtres.email.trim().toLowerCase(), mode: 'insensitive' },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    return invitations.map((invitation) => this.versReponse(invitation));
  }

  /**
   * Remet l'invitation en attente avec une nouvelle expiration, puis renvoie l'e-mail.
   * Enregistre la notification `INVITATION_RENVOYEE`.
   *
   * @param id - Identifiant de l'invitation.
   * @returns L'invitation après la tentative d'envoi.
   * @throws NotFoundException si l'invitation n'existe pas.
   * @throws ConflictException si elle est acceptée ou dans un état non renvoyable.
   * @throws BadGatewayException si Keycloak n'a pas pu envoyer l'e-mail.
   */
  async renvoyer(id: number): Promise<InvitationResponseDto> {
    const invitation = await this.prisma.invitation.findUnique({
      where: { id },
    });
    if (invitation === null) {
      throw new NotFoundException(`L’invitation ${id} est introuvable.`);
    }
    if (invitation.statut === StatutInvitation.ACCEPTEE) {
      throw new ConflictException('Cette invitation a déjà été acceptée.');
    }
    if (!STATUTS_RENVOYABLES.includes(invitation.statut)) {
      throw new ConflictException(
        'Cette invitation ne peut pas être renvoyée dans son état actuel.',
      );
    }

    const reactualisee = await this.notifications.executerEtNotifier(
      (tx) =>
        tx.invitation.update({
          where: { id },
          data: {
            statut: StatutInvitation.EN_ATTENTE,
            expireLe: this.prochaineExpiration(),
            derniereErreur: null,
          },
        }),
      (i) => ({ type: 'INVITATION_RENVOYEE', ressourceId: String(i.id), libelle: i.email }),
    );
    const resultat = await this.tenterEnvoi(reactualisee);
    if (resultat.statut === StatutInvitation.ECHEC) {
      throw new BadGatewayException(
        `L’invitation n’a pas pu être envoyée. ${resultat.derniereErreur ?? 'Erreur inconnue.'}`,
      );
    }
    return this.versReponse(resultat);
  }

  /**
   * Annule une invitation et enregistre la notification `INVITATION_ANNULEE`.
   * L'invitation n'ayant pas été acceptée, la personne ne s'est jamais connectée :
   * son compte (local et Keycloak) est supprimé, pour ne laisser aucun accès
   * orphelin. Si le compte a malgré tout des traces (journal, demandes…), il est
   * désactivé à la place.
   *
   * @param id - Identifiant de l'invitation.
   * @throws NotFoundException si l'invitation n'existe pas.
   * @throws ConflictException si elle est déjà acceptée, ou si c'est celle d'un super admin.
   */
  async annuler(id: number): Promise<InvitationResponseDto> {
    const invitation = await this.prisma.invitation.findUnique({
      where: { id },
    });
    if (invitation === null) {
      throw new NotFoundException(`L’invitation ${id} est introuvable.`);
    }
    if (invitation.statut === StatutInvitation.ACCEPTEE) {
      throw new ConflictException(
        'Une invitation acceptée ne peut pas être annulée.',
      );
    }
    const annulee = await this.notifications.executerEtNotifier(
      async (tx) => {
        if (invitation.utilisateurId !== null) {
          // Annuler retire le compte : celui d'un super admin est protégé.
          const superAdmin = await tx.utilisateur.count({
            where: { id: invitation.utilisateurId, superAdmin: { not: null } },
          });
          if (superAdmin > 0) {
            throw new ConflictException(
              'Cette invitation est celle d’un super admin : l’annuler supprimerait son compte.',
            );
          }
          // Coupe l'accès dans la même transaction ; le compte est retiré ensuite.
          await tx.utilisateur.updateMany({
            where: { id: invitation.utilisateurId },
            data: { actif: false },
          });
        }
        return tx.invitation.update({
          where: { id },
          data: { statut: StatutInvitation.ANNULEE },
        });
      },
      (i) => ({ type: 'INVITATION_ANNULEE', ressourceId: String(i.id), libelle: i.email }),
    );
    const supprime = await this.retirerCompteInvite(invitation);
    return this.versReponse(supprime ? { ...annulee, utilisateurId: null } : annulee);
  }

  /**
   * Supprime le compte local et l'identité Keycloak de l'invité ; à défaut
   * (traces liées au compte), le désactive.
   *
   * @returns `true` si le compte local a été supprimé.
   */
  private async retirerCompteInvite(invitation: InvitationModel): Promise<boolean> {
    const utilisateur =
      invitation.utilisateurId === null
        ? null
        : await this.prisma.utilisateur.findUnique({
            where: { id: invitation.utilisateurId },
            select: { id: true, keycloakId: true },
          });
    const keycloakId = utilisateur?.keycloakId ?? invitation.keycloakId;

    let supprime = false;
    if (utilisateur !== null) {
      try {
        await this.prisma.utilisateur.delete({ where: { id: utilisateur.id } });
        supprime = true;
      } catch (erreur) {
        this.logger.warn(
          `Compte ${utilisateur.id} conservé (traces liées) : désactivation. ${String(erreur)}`,
        );
        await this.prisma.utilisateur.update({
          where: { id: utilisateur.id },
          data: { actif: false },
        });
      }
    }

    if (keycloakId) {
      try {
        if (supprime || utilisateur === null) {
          await this.keycloak.supprimerUtilisateur(keycloakId);
        } else {
          await this.keycloak.desactiverUtilisateur(keycloakId);
        }
      } catch (erreur) {
        this.logger.error(
          `Identité Keycloak ${keycloakId} non retirée : ${String(erreur)}`,
        );
      }
    }
    return supprime;
  }

  /** Marque les invitations acceptées pour une adresse e-mail. */
  async marquerAcceptees(email: string): Promise<void> {
    await this.prisma.invitation.updateMany({
      where: {
        email: email.trim().toLowerCase(),
        statut: { in: [StatutInvitation.EN_ATTENTE, StatutInvitation.ENVOYEE] },
      },
      data: {
        statut: StatutInvitation.ACCEPTEE,
        accepteeLe: new Date(),
        derniereErreur: null,
      },
    });
  }

  /**
   * Demande à Keycloak d'envoyer l'e-mail d'actions et enregistre le résultat
   * (`ENVOYEE` ou `ECHEC` avec le message d'erreur) ; ne lève jamais.
   */
  private async tenterEnvoi(
    invitation: InvitationModel,
  ): Promise<InvitationModel> {
    if (invitation.keycloakId === null) {
      return this.prisma.invitation.update({
        where: { id: invitation.id },
        data: {
          statut: StatutInvitation.ECHEC,
          derniereErreur:
            'Aucune identité Keycloak n’est associée à cette invitation.',
        },
      });
    }

    try {
      await this.keycloak.envoyerEmailActions(
        invitation.keycloakId,
        ACTIONS_INVITATION,
        env.KEYCLOAK_BFF_CLIENT_ID,
        env.KEYCLOAK_REGISTRATION_CALLBACK_URL,
        env.KEYCLOAK_INVITATION_TTL_SECONDS,
      );
      return await this.prisma.invitation.update({
        where: { id: invitation.id },
        data: {
          statut: StatutInvitation.ENVOYEE,
          envoyeeLe: new Date(),
          derniereErreur: null,
        },
      });
    } catch (erreur: unknown) {
      const message = messageEchecEnvoi(erreur);
      return this.prisma.invitation.update({
        where: { id: invitation.id },
        data: {
          statut: StatutInvitation.ECHEC,
          derniereErreur: message.slice(0, 2000),
        },
      });
    }
  }

  /** Passe en `EXPIREE` les invitations en attente ou envoyées dont la date est dépassée. */
  private async marquerExpirees(): Promise<void> {
    await this.prisma.invitation.updateMany({
      where: {
        statut: { in: [StatutInvitation.EN_ATTENTE, StatutInvitation.ENVOYEE] },
        expireLe: { lt: new Date() },
      },
      data: { statut: StatutInvitation.EXPIREE },
    });
  }

  /** Date d'expiration d'une invitation envoyée maintenant. */
  private prochaineExpiration(): Date {
    return new Date(
      Date.now() + env.KEYCLOAK_INVITATION_TTL_SECONDS * 1000,
    );
  }

  /** Convertit une invitation en DTO de réponse. */
  versReponse(invitation: InvitationModel): InvitationResponseDto {
    return {
      id: invitation.id,
      email: invitation.email,
      keycloakId: invitation.keycloakId,
      statut: invitation.statut,
      expireLe: invitation.expireLe,
      envoyeeLe: invitation.envoyeeLe,
      accepteeLe: invitation.accepteeLe,
      derniereErreur: invitation.derniereErreur,
      utilisateurId: invitation.utilisateurId,
      creeeParId: invitation.createdBy,
      createdAt: invitation.createdAt,
      updatedAt: invitation.updatedAt,
    };
  }
}

/**
 * Explique l'échec d'envoi d'une invitation en des termes utiles à l'administrateur
 * (U2) : Keycloak répond 500 quand son serveur d'envoi (SMTP) est injoignable ou
 * refuse les identifiants.
 */
export function messageEchecEnvoi(erreur: unknown): string {
  if (erreur instanceof KeycloakAdminError && erreur.status >= 500) {
    return 'Keycloak n’a pas pu envoyer l’e-mail : le serveur d’envoi (SMTP) est injoignable ou refuse les identifiants. Vérifiez la configuration SMTP du realm (scripts/keycloak-smtp.sh).';
  }
  if (erreur instanceof Error && (erreur.name === 'TimeoutError' || erreur.name === 'AbortError')) {
    return 'Keycloak n’a pas répondu à temps. Réessayez dans un instant.';
  }
  if (erreur instanceof TypeError) {
    return 'Keycloak est injoignable. Vérifiez qu’il est démarré.';
  }
  return erreur instanceof Error ? erreur.message : String(erreur);
}
