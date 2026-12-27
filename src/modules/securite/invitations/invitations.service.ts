import {
  Logger,
  BadGatewayException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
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
import { AuditContextService } from '../../../infrastructure/audit/audit-context.service.js';
import { etatInvitation, statutsPermettant } from './domain/etat-invitation.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import type { InvitationResponseDto } from './dtos/invitation.dto.js';
import { NotificationService } from '../../notification/notification.service.js';

const ACTIONS_INVITATION = [
  'VERIFY_EMAIL',
  'UPDATE_PROFILE',
  'UPDATE_PASSWORD',
] as const;

/** Invitations vérifiées en même temps auprès de Keycloak. */
const VERIFICATIONS_SIMULTANEES = 5;

const KEYCLOAK_INDISPONIBLE =
  'Keycloak ne répond pas : impossible de vérifier si cette personne a déjà créé son compte. Rien n’a été modifié, réessayez dans un instant.';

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
  private synchronisation?: Promise<void>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly keycloak: KeycloakAdminService,
    private readonly notifications: NotificationService,
    @Optional() private readonly audit?: AuditContextService,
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
   * Liste les invitations, les plus récentes d'abord. Marque d'abord comme acceptées
   * celles dont la personne a créé son compte, puis comme expirées celles dont la
   * date est dépassée.
   *
   * @param filtres - Statut exact et recherche partielle sur l'e-mail (insensible à la casse).
   */
  async lister(filtres: FiltresInvitations = {}): Promise<InvitationResponseDto[]> {
    await this.synchroniser();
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
   * Marque « acceptée » chaque invitation ouverte dont la personne a créé son compte
   * (mot de passe choisi) ou s'est connectée. Keycloak ne prévient pas l'application :
   * elle le lui demande avant d'afficher les invitations ou les comptes.
   *
   * Ne lève jamais : sans Keycloak, les derniers états connus restent affichés, et
   * renvoyer ou annuler refait la vérification.
   */
  synchroniser(): Promise<void> {
    this.synchronisation ??= this.accepterComptesCrees()
      .catch((erreur: unknown) => {
        this.logger.warn(`Invitations non vérifiées auprès de Keycloak : ${String(erreur)}`);
      })
      .finally(() => {
        this.synchronisation = undefined;
      });
    return this.synchronisation;
  }

  private async accepterComptesCrees(): Promise<void> {
    const ouvertes = await this.prisma.invitation.findMany({
      where: { statut: { in: statutsPermettant('accepter') } },
      orderBy: { id: 'desc' },
    });
    for (let i = 0; i < ouvertes.length; i += VERIFICATIONS_SIMULTANEES) {
      // Au premier lot en échec, on arrête : Keycloak est indisponible.
      await Promise.all(
        ouvertes.slice(i, i + VERIFICATIONS_SIMULTANEES).map(async (invitation) => {
          const creeLe = await this.compteCreeLe(invitation);
          if (creeLe !== null) await this.accepter(invitation, creeLe);
        }),
      );
    }
  }

  /**
   * Date à laquelle la personne invitée a créé son compte : sa première connexion, ou
   * le choix de son mot de passe. Un mot de passe plus ancien que l'invitation ne
   * compte pas : l'adresse existait déjà dans Keycloak.
   */
  private async compteCreeLe(invitation: InvitationModel): Promise<Date | null> {
    if (invitation.utilisateurId !== null) {
      const utilisateur = await this.prisma.utilisateur.findUnique({
        where: { id: invitation.utilisateurId },
        select: { premiereConnexionLe: true },
      });
      if (utilisateur?.premiereConnexionLe) return utilisateur.premiereConnexionLe;
    }
    if (invitation.keycloakId === null) return null;
    const choisiLe = await this.keycloak.motDePasseChoisiLe(invitation.keycloakId);
    return choisiLe !== null && choisiLe >= invitation.createdAt ? choisiLe : null;
  }

  /** Marque l'invitation acceptée, au nom de la personne invitée ; sans effet si son état a changé entre-temps. */
  private async accepter(invitation: InvitationModel, accepteeLe: Date): Promise<void> {
    const ecrire = () =>
      this.prisma.invitation.updateMany({
        where: { id: invitation.id, statut: { in: statutsPermettant('accepter') } },
        data: { statut: StatutInvitation.ACCEPTEE, accepteeLe, derniereErreur: null },
      });
    if (this.audit === undefined || invitation.utilisateurId === null) await ecrire();
    else
      await this.audit.executerComme(
        invitation.utilisateurId,
        'Création du compte par l’invitation',
        ecrire,
      );
  }

  /**
   * Refuse l'action si la personne a créé son compte, après avoir marqué son
   * invitation acceptée.
   *
   * @throws ConflictException si le compte est créé.
   * @throws BadGatewayException si Keycloak ne répond pas.
   */
  private async verifierCompteNonCree(invitation: InvitationModel): Promise<void> {
    let creeLe: Date | null;
    try {
      creeLe = await this.compteCreeLe(invitation);
    } catch (erreur: unknown) {
      this.logger.warn(`Invitation ${invitation.id} non vérifiée : ${String(erreur)}`);
      throw new BadGatewayException(KEYCLOAK_INDISPONIBLE);
    }
    if (creeLe === null) return;
    await this.accepter(invitation, creeLe);
    // L'état « acceptée » porte le message de refus.
    etatInvitation(StatutInvitation.ACCEPTEE).annuler();
  }

  /** Charge l'invitation, sinon lève `NotFoundException`. */
  private async trouverOuEchouer(id: number): Promise<InvitationModel> {
    const invitation = await this.prisma.invitation.findUnique({ where: { id } });
    if (invitation === null) {
      throw new NotFoundException(`L’invitation ${id} est introuvable.`);
    }
    return invitation;
  }

  /** Verrouille l'invitation jusqu'à la fin de la transaction et relit son statut. */
  private async verrouiller(tx: Prisma.TransactionClient, id: number): Promise<InvitationModel> {
    await tx.$queryRaw`SELECT 1 FROM "securite"."invitations" WHERE "id" = ${id} FOR UPDATE`;
    return tx.invitation.findUniqueOrThrow({ where: { id } });
  }

  /**
   * Remet l'invitation en attente avec une nouvelle expiration, puis renvoie l'e-mail.
   * Enregistre la notification `INVITATION_RENVOYEE`.
   *
   * @param id - Identifiant de l'invitation.
   * @returns L'invitation après la tentative d'envoi.
   * @throws NotFoundException si l'invitation n'existe pas.
   * @throws ConflictException si elle est acceptée ou annulée, ou si le compte est créé.
   * @throws BadGatewayException si Keycloak ne répond pas ou n'a pas pu envoyer l'e-mail.
   */
  async renvoyer(id: number): Promise<InvitationResponseDto> {
    const invitation = await this.trouverOuEchouer(id);
    etatInvitation(invitation.statut).renvoyer();
    await this.verifierCompteNonCree(invitation);

    const reactualisee = await this.notifications.executerEtNotifier(
      async (tx) => {
        const { statut } = await this.verrouiller(tx, id);
        return tx.invitation.update({
          where: { id },
          data: {
            statut: etatInvitation(statut).renvoyer(),
            expireLe: this.prochaineExpiration(),
            derniereErreur: null,
          },
        });
      },
      (i) => ({ type: 'INVITATION_RENVOYEE', ressourceId: String(i.id), libelle: i.email }),
    );
    // Une annulation interrompue a pu laisser le compte bloqué dans Keycloak.
    await this.debloquer(reactualisee);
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
   * Le compte n'ayant jamais été créé par la personne, il est supprimé (local et
   * Keycloak), pour ne laisser aucun accès orphelin. S'il a malgré tout des traces
   * (journal, demandes…), il est désactivé à la place.
   *
   * L'identité Keycloak est bloquée avant la vérification : la personne ne peut
   * donc pas finir de créer son compte pendant qu'on le supprime. En cas de refus,
   * elle est débloquée.
   *
   * @param id - Identifiant de l'invitation.
   * @throws NotFoundException si l'invitation n'existe pas.
   * @throws ConflictException si elle est acceptée ou annulée, si le compte est créé, ou
   * si c'est celle d'un super admin.
   * @throws BadGatewayException si Keycloak ne répond pas : rien n'est supprimé.
   */
  async annuler(id: number): Promise<InvitationResponseDto> {
    const invitation = await this.trouverOuEchouer(id);
    etatInvitation(invitation.statut).annuler();
    await this.verifierPasSuperAdmin(this.prisma, invitation);

    let annulee: InvitationModel;
    try {
      await this.bloquer(invitation);
      await this.verifierCompteNonCree(invitation);
      annulee = await this.notifications.executerEtNotifier(
        async (tx) => {
          const { statut } = await this.verrouiller(tx, id);
          const statutFinal = etatInvitation(statut).annuler();
          await this.verifierPasSuperAdmin(tx, invitation);
          if (invitation.utilisateurId !== null) {
            // Coupe l'accès dans la même transaction ; le compte est retiré ensuite.
            // Le compte d'une personne entrée entre-temps n'est pas touché.
            const { count } = await tx.utilisateur.updateMany({
              where: { id: invitation.utilisateurId, premiereConnexionLe: null },
              data: { actif: false },
            });
            if (count === 0) etatInvitation(StatutInvitation.ACCEPTEE).annuler();
          }
          return tx.invitation.update({ where: { id }, data: { statut: statutFinal } });
        },
        (i) => ({ type: 'INVITATION_ANNULEE', ressourceId: String(i.id), libelle: i.email }),
      );
    } catch (erreur: unknown) {
      await this.debloquer(invitation);
      throw erreur;
    }
    const supprime = await this.retirerCompteInvite(invitation);
    return this.versReponse(supprime ? { ...annulee, utilisateurId: null } : annulee);
  }

  /** Annuler retire le compte : celui d'un super admin est protégé. */
  private async verifierPasSuperAdmin(
    client: Prisma.TransactionClient,
    { utilisateurId }: InvitationModel,
  ): Promise<void> {
    if (utilisateurId === null) return;
    const superAdmin = await client.utilisateur.count({
      where: { id: utilisateurId, superAdmin: { not: null } },
    });
    if (superAdmin > 0) {
      throw new ConflictException(
        'Cette invitation est celle d’un super admin : l’annuler supprimerait son compte.',
      );
    }
  }

  /** Bloque l'identité Keycloak de l'invité ; sans effet si elle n'existe plus. */
  private async bloquer({ id, keycloakId }: InvitationModel): Promise<void> {
    if (keycloakId === null) return;
    try {
      await this.keycloak.desactiverUtilisateur(keycloakId);
    } catch (erreur: unknown) {
      if (erreur instanceof KeycloakAdminError && erreur.status === 404) return;
      this.logger.warn(`Invitation ${id} : compte Keycloak non bloqué. ${String(erreur)}`);
      throw new BadGatewayException(KEYCLOAK_INDISPONIBLE);
    }
  }

  /**
   * Débloque l'identité Keycloak si le compte local est actif : une annulation
   * simultanée qui a abouti l'a rendu inactif, et il doit alors rester bloqué.
   * Ne lève jamais.
   */
  private async debloquer({ id, keycloakId, utilisateurId }: InvitationModel): Promise<void> {
    if (keycloakId === null || utilisateurId === null) return;
    try {
      const actif = await this.prisma.utilisateur.count({
        where: { id: utilisateurId, actif: true },
      });
      if (actif > 0) await this.keycloak.activerUtilisateur(keycloakId);
    } catch (erreur: unknown) {
      this.logger.warn(`Invitation ${id} : compte Keycloak non débloqué. ${String(erreur)}`);
    }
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

  /**
   * Demande à Keycloak d'envoyer l'e-mail d'actions et enregistre le résultat
   * (`ENVOYEE` ou `ECHEC` avec le message d'erreur) ; ne lève jamais.
   */
  private async tenterEnvoi(
    invitation: InvitationModel,
  ): Promise<InvitationModel> {
    if (invitation.keycloakId === null) {
      return this.enregistrerEnvoi(invitation.id, {
        statut: StatutInvitation.ECHEC,
        derniereErreur: 'Aucune identité Keycloak n’est associée à cette invitation.',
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
    } catch (erreur: unknown) {
      return this.enregistrerEnvoi(invitation.id, {
        statut: StatutInvitation.ECHEC,
        derniereErreur: messageEchecEnvoi(erreur).slice(0, 2000),
      });
    }
    return this.enregistrerEnvoi(invitation.id, {
      statut: StatutInvitation.ENVOYEE,
      envoyeeLe: new Date(),
      derniereErreur: null,
    });
  }

  /** Enregistre le résultat de l'envoi, sauf si l'invitation a été annulée ou acceptée pendant ce temps. */
  private async enregistrerEnvoi(
    id: number,
    data: Prisma.InvitationUpdateManyMutationInput,
  ): Promise<InvitationModel> {
    await this.prisma.invitation.updateMany({
      where: { id, statut: StatutInvitation.EN_ATTENTE },
      data,
    });
    return this.prisma.invitation.findUniqueOrThrow({ where: { id } });
  }

  /** Passe en `EXPIREE` les invitations en attente ou envoyées dont la date est dépassée. */
  private async marquerExpirees(): Promise<void> {
    await this.prisma.invitation.updateMany({
      where: {
        statut: { in: statutsPermettant('expirer') },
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
