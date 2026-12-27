import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { NiveauSuperAdmin, StatutInvitation } from '../../generated/prisma/enums.js';
import { PrismaService } from '../../infrastructure/prisma/prisma.service.js';
import { KeycloakAdminService, KeycloakAdminError } from '../auth/keycloak/keycloak-admin.service.js';
import { SessionService } from '../auth/session/session.service.js';
import { InvitationsService } from '../securite/invitations/invitations.service.js';
import { verifierCompteProtege, type Acteur } from '../securite/authorization/super-admin.js';
import {
  CreerUtilisateurDto,
  FiltresUtilisateursDto,
  ModifierUtilisateurDto,
  type UtilisateurReponseAvecMessageDto,
  type UtilisateurResponseDto,
} from './dtos/utilisateur.dto.js';
import { NotificationService, champsFournis } from '../notification/notification.service.js';
import { verifierVersion, versionDe, versionPerimee } from '../../common/concurrence/version.js';

const UTILISATEUR_SELECT = {
  id: true,
  keycloakId: true,
  nom: true,
  email: true,
  actif: true,
  superAdmin: true,
  premiereConnexionLe: true,
  profil: true,
  createdAt: true,
  updatedAt: true,
  roles: {
    where: { role: { actif: true } },
    select: {
      role: {
        select: {
          id: true,
          code: true,
          nom: true,
        },
      },
    },
    orderBy: { role: { code: 'asc' } },
  },
  groupes: {
    where: { groupe: { actif: true } },
    select: {
      groupe: {
        select: { id: true, code: true, nom: true, type: true },
      },
    },
    orderBy: { groupe: { code: 'asc' } },
  },
  invitationsRecues: {
    where: { statut: StatutInvitation.ACCEPTEE },
    select: { id: true },
    take: 1,
  },
} as const;

type UtilisateurAvecRelations = Prisma.UtilisateurGetPayload<{
  select: typeof UTILISATEUR_SELECT;
}>;

/** Toute attribution compte, même par un rôle désactivé : il peut être réactivé. */
const COMPTE_DROITS = { _count: { select: { roles: true, groupes: true } } } as const;

const aDesDroits = (u: { _count: { roles: number; groupes: number } }) =>
  u._count.roles > 0 || u._count.groupes > 0;

type RoleAssigne = {
  id: number;
  code: string;
  actif: boolean;
};

/** Gestion des utilisateurs, synchronisée avec Keycloak ; chaque écriture enregistre une notification. */
@Injectable()
export class UtilisateurService {
  private readonly logger = new Logger(UtilisateurService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly keycloak: KeycloakAdminService,
    private readonly invitations: InvitationsService,
    private readonly sessions: SessionService,
    private readonly notifications: NotificationService,
  ) {}

  /**
   * Liste les utilisateurs, actifs d'abord puis par nom.
   *
   * @param filtres - Codes de rôle séparés par des virgules, état actif, recherche sur le nom ou l'e-mail.
   * @throws BadRequestException si le filtre de rôle est vide ou contient un rôle inconnu ou inactif.
   */
  async lister(
    filtres: FiltresUtilisateursDto = {},
  ): Promise<UtilisateurResponseDto[]> {
    const codesRoles = this.analyserRolesFiltre(filtres.role);
    const roles =
      codesRoles === undefined ? undefined : await this.chargerRoles(codesRoles);
    await this.invitations.synchroniser();
    const utilisateurs = await this.prisma.utilisateur.findMany({
      where: {
        ...(roles === undefined
          ? {}
          : { roles: { some: { roleId: { in: roles.map(({ id }) => id) } } } }),
        ...(filtres.actif === undefined ? {} : { actif: filtres.actif }),
        ...(filtres.recherche === undefined ||
        filtres.recherche.trim().length === 0
          ? {}
          : {
              OR: [
                {
                  nom: {
                    contains: filtres.recherche.trim(),
                    mode: 'insensitive',
                  },
                },
                {
                  email: {
                    contains: filtres.recherche.trim(),
                    mode: 'insensitive',
                  },
                },
              ],
            }),
      },
      select: UTILISATEUR_SELECT,
      orderBy: [{ actif: 'desc' }, { nom: 'asc' }, { id: 'asc' }],
    });
    return utilisateurs.map((utilisateur) => this.versReponse(utilisateur));
  }

  /**
   * Renvoie un utilisateur avec ses rôles et groupes actifs.
   *
   * @throws NotFoundException si l'utilisateur n'existe pas.
   */
  async obtenir(id: number): Promise<UtilisateurResponseDto> {
    const utilisateur = await this.trouverOuEchouer(id);
    return this.versReponse(utilisateur);
  }

  /**
   * Crée l'identité Keycloak (ou réutilise celle qui existe), le compte local avec ses
   * rôles et groupes, puis envoie l'invitation. Enregistre la notification `UTILISATEUR_CREE`.
   * Si le compte local échoue, l'identité Keycloak tout juste créée est supprimée.
   * Un échec d'envoi de l'invitation n'annule pas la création : il est signalé dans le message.
   *
   * @param acteur - Auteur de l'invitation ; seul un super admin peut donner des droits.
   * @param donnees - Nom, e-mail, codes de rôle et identifiants de groupe.
   * @param options - Chemin de l'image de profil.
   * @throws ForbiddenException si des droits sont donnés sans être super admin.
   * @throws BadRequestException si un rôle ou un groupe est inconnu ou inactif.
   * @throws ConflictException si l'e-mail est déjà utilisé (localement ou dans Keycloak).
   * @throws BadGatewayException si Keycloak ne répond pas correctement.
   */
  async creer(
    acteur: Acteur,
    donnees: CreerUtilisateurDto,
    options: { profil?: string } = {},
  ): Promise<UtilisateurReponseAvecMessageDto> {
    if (
      acteur.superAdmin === null &&
      ((donnees.roles?.length ?? 0) > 0 || (donnees.groupes?.length ?? 0) > 0)
    ) {
      throw new ForbiddenException(
        'Seul un super admin peut donner des rôles ou des groupes. Envoyez l’invitation sans droits.',
      );
    }
    const roles = await this.chargerRoles(donnees.roles ?? []);
    const groupes = await this.chargerGroupes(donnees.groupes ?? []);
    const email = donnees.email.trim().toLowerCase();

    const existant = await this.prisma.utilisateur.findUnique({
      where: { email },
      select: { id: true },
    });
    if (existant !== null) {
      throw new ConflictException(
        'Cette adresse e-mail est déjà associée à un utilisateur.',
      );
    }

    let identite: Awaited<
      ReturnType<KeycloakAdminService['creerUtilisateur']>
    >;
    try {
      identite = await this.keycloak.creerUtilisateur({
        email,
        nom: donnees.nom,
      });
    } catch (erreur: unknown) {
      this.traduireErreurKeycloak(erreur);
    }

    let utilisateur: UtilisateurAvecRelations;
    try {
      utilisateur = await this.notifications.executerEtNotifier(
        (tx) =>
          tx.utilisateur.create({
        data: {
          keycloakId: identite.utilisateur.id,
          nom: donnees.nom,
          email,
          profil: options.profil,
          roles: {
            create: roles.map(({ id: roleId }) => ({ roleId })),
          },
          groupes: {
            create: groupes.map(({ id: groupeId }) => ({ groupeId })),
          },
        },
        select: UTILISATEUR_SELECT,
      }),
        (u) => ({
          type: 'UTILISATEUR_CREE',
          ressourceId: String(u.id),
          libelle: `${u.nom} (${email})`,
        }),
      );
    } catch (erreur: unknown) {
      if (identite.cree) {
        await this.keycloak
          .supprimerUtilisateur(identite.utilisateur.id)
          .catch((nettoyage: unknown) => {
            this.logger.warn(
              `Impossible de supprimer l’identité Keycloak orpheline ${identite.utilisateur.id}: ${
                nettoyage instanceof Error
                  ? nettoyage.message
                  : String(nettoyage)
              }`,
            );
          });
      }
      if (this.estErreurPrisma(erreur, 'P2002')) {
        throw new ConflictException(
          'Cette adresse e-mail ou cette identité est déjà associée à un utilisateur.',
        );
      }
      throw erreur;
    }

    const invitation = await this.invitations.envoyer({
      utilisateurId: utilisateur.id,
      email,
      keycloakId: identite.utilisateur.id,
      creeeParId: acteur.id,
    });

    return {
      message:
        invitation.statut === StatutInvitation.ENVOYEE
          ? 'L’utilisateur a été créé et l’invitation a été envoyée.'
          : 'L’utilisateur a été créé, mais l’invitation n’a pas pu être envoyée. Elle peut être renvoyée depuis la liste des invitations.',
      utilisateur: this.versReponse(utilisateur),
      invitation: this.invitations.versReponse(invitation),
    };
  }

  /**
   * Modifie le nom, l'e-mail ou l'image de profil. Met d'abord à jour Keycloak, puis
   * le compte local ; si l'écriture locale échoue, Keycloak est restauré.
   * Enregistre la notification `UTILISATEUR_MODIFIE`.
   *
   * @param acteur - Auteur de la modification.
   * @param id - Identifiant de l'utilisateur.
   * @param donnees - Champs à modifier.
   * @param options - Chemin de la nouvelle image de profil.
   * @throws ForbiddenException si le compte est protégé, ou si l'e-mail d'un compte
   * qui a des droits est changé par quelqu'un qui n'est pas super admin.
   * @throws BadRequestException si aucun champ n'est fourni.
   * @throws NotFoundException si l'utilisateur n'existe pas.
   * @throws ConflictException si l'e-mail est déjà utilisé.
   * @throws BadGatewayException si Keycloak ne répond pas correctement.
   */
  async modifier(
    acteur: Acteur,
    id: number,
    donnees: ModifierUtilisateurDto,
    options: { profil?: string; version?: Date } = {},
  ): Promise<UtilisateurResponseDto> {
    if (
      donnees.nom === undefined &&
      donnees.email === undefined &&
      options.profil === undefined
    ) {
      throw new BadRequestException(
        'Au moins un champ doit être fourni pour modifier l’utilisateur.',
      );
    }

    const existant = await this.prisma.utilisateur.findUnique({
      where: { id },
      select: {
        id: true,
        keycloakId: true,
        nom: true,
        email: true,
        profil: true,
        superAdmin: true,
        updatedAt: true,
        ...COMPTE_DROITS,
      },
    });
    if (existant === null) {
      throw new NotFoundException(`L’utilisateur ${id} est introuvable.`);
    }
    verifierCompteProtege(acteur, existant, { soiMeme: true });
    // Contrôle anticipé, avant l'appel à Keycloak ; il est refait de façon
    // atomique dans la transaction.
    if (options.version && existant.updatedAt.getTime() !== options.version.getTime()) {
      throw versionPerimee();
    }

    const email = donnees.email?.trim().toLowerCase();
    const emailChange = email !== undefined && email !== existant.email;
    const nomChange =
      donnees.nom !== undefined && donnees.nom !== existant.nom;

    if (emailChange && email !== undefined) {
      // Changer l'e-mail, c'est pouvoir prendre le compte et ses droits.
      verifierCompteProtege(acteur, existant);
      if (acteur.superAdmin === null && aDesDroits(existant)) {
        throw new ForbiddenException(
          'Ce compte a des droits : seul un super admin peut changer son adresse e-mail.',
        );
      }
      const autre = await this.prisma.utilisateur.findUnique({
        where: { email },
        select: { id: true },
      });
      if (autre !== null && autre.id !== id) {
        throw new ConflictException(
          'Cette adresse e-mail est déjà associée à un autre utilisateur.',
        );
      }
    }

    const miseAJourKeycloak: {
      email?: string;
      username?: string;
      firstName?: string;
    } = {};
    if (emailChange) {
      miseAJourKeycloak.email = email;
      miseAJourKeycloak.username = email;
    }
    if (nomChange) {
      miseAJourKeycloak.firstName = donnees.nom;
    }

    if (
      existant.keycloakId !== null &&
      Object.keys(miseAJourKeycloak).length > 0
    ) {
      try {
        await this.keycloak.mettreAJourUtilisateur(
          existant.keycloakId,
          miseAJourKeycloak,
        );
      } catch (erreur: unknown) {
        this.traduireErreurKeycloak(erreur);
      }
    }

    try {
      await this.notifications.executerEtNotifier(
        async (tx) => {
          await verifierVersion(tx, '"utilisateur"."utilisateur"', 'id', id, options.version);
          return tx.utilisateur.update({
            where: { id },
            data: {
              nom: donnees.nom,
              email: emailChange ? email : undefined,
              ...(options.profil === undefined
                ? {}
                : { profil: options.profil }),
            },
            select: { nom: true },
          });
        },
        (u) => ({
          type: 'UTILISATEUR_MODIFIE',
          ressourceId: String(id),
          libelle: u.nom,
          payload: {
            champsModifies: [
              ...champsFournis(donnees),
              ...(options.profil === undefined ? [] : ['profil']),
            ],
          },
        }),
      );
    } catch (erreur: unknown) {
      if (
        existant.keycloakId !== null &&
        Object.keys(miseAJourKeycloak).length > 0
      ) {
        await this.restaurerIdentiteKeycloak(
          existant.keycloakId,
          existant,
          miseAJourKeycloak,
        );
      }
      if (this.estErreurPrisma(erreur, 'P2002')) {
        throw new ConflictException(
          'Cette adresse e-mail est déjà associée à un autre utilisateur.',
        );
      }
      if (this.estErreurPrisma(erreur, 'P2025')) {
        throw new NotFoundException(`L’utilisateur ${id} est introuvable.`);
      }
      throw erreur;
    }

    return await this.obtenir(id);
  }

  /**
   * Remplace les rôles directs dans une transaction et enregistre la notification
   * `UTILISATEUR_MODIFIE`. N'écrit que les différences : le journal ne montre que
   * les rôles réellement donnés ou retirés.
   *
   * @param acteur - Super admin qui agit.
   * @param id - Identifiant de l'utilisateur.
   * @param codes - Codes des rôles (insensibles à la casse).
   * @throws NotFoundException si l'utilisateur n'existe pas.
   * @throws BadRequestException si un rôle est inconnu ou inactif.
   * @throws ForbiddenException si c'est le compte d'un autre super admin.
   */
  async definirRoles(
    acteur: Acteur,
    id: number,
    codes: string[],
  ): Promise<UtilisateurResponseDto> {
    await this.verifierDroitsModifiables(acteur, id);
    const roles = await this.chargerRoles(codes);
    if (roles.length > 0) await this.verifierPeutRecevoirDesDroits(id);
    await this.prisma.$transaction(async (transaction) => {
      await transaction.utilisateurRole.deleteMany({
        where: { utilisateurId: id, roleId: { notIn: roles.map((r) => r.id) } },
      });
      await transaction.utilisateurRole.createMany({
        data: roles.map(({ id: roleId }) => ({ utilisateurId: id, roleId })),
        skipDuplicates: true,
      });
      await this.notifierModification(transaction, id, ['roles']);
    });
    this.notifications.publier();

    return await this.obtenir(id);
  }

  /**
   * Remplace les groupes dans une transaction et enregistre la notification
   * `UTILISATEUR_MODIFIE`. N'écrit que les différences, comme `definirRoles`.
   *
   * @param acteur - Super admin qui agit.
   * @param id - Identifiant de l'utilisateur.
   * @param identifiants - Identifiants des groupes.
   * @throws NotFoundException si l'utilisateur n'existe pas.
   * @throws BadRequestException si un groupe est inconnu ou inactif.
   * @throws ForbiddenException si c'est le compte d'un autre super admin.
   */
  async definirGroupes(
    acteur: Acteur,
    id: number,
    identifiants: number[],
  ): Promise<UtilisateurResponseDto> {
    await this.verifierDroitsModifiables(acteur, id);
    const groupes = await this.chargerGroupes(identifiants);
    if (groupes.length > 0) await this.verifierPeutRecevoirDesDroits(id);

    await this.prisma.$transaction(async (transaction) => {
      await transaction.groupeMembre.deleteMany({
        where: { utilisateurId: id, groupeId: { notIn: groupes.map((g) => g.id) } },
      });
      await transaction.groupeMembre.createMany({
        data: groupes.map(({ id: groupeId }) => ({ utilisateurId: id, groupeId })),
        skipDuplicates: true,
      });
      await this.notifierModification(transaction, id, ['groupes']);
    });
    this.notifications.publier();

    return await this.obtenir(id);
  }

  /**
   * Désactive le compte, enregistre la notification `UTILISATEUR_MODIFIE`, révoque ses
   * sessions puis désactive l'identité Keycloak et ferme ses sessions. Un échec côté
   * Keycloak est seulement journalisé. Sans effet si le compte est déjà inactif.
   *
   * @throws NotFoundException si l'utilisateur n'existe pas.
   * @throws ForbiddenException si c'est le compte d'un super admin et que l'acteur n'est pas le principal.
   * @throws ConflictException si c'est le super admin principal.
   */
  async desactiver(acteur: Acteur, id: number): Promise<UtilisateurResponseDto> {
    const utilisateur = await this.trouverOuEchouer(id);
    verifierCompteProtege(acteur, utilisateur);
    if (utilisateur.superAdmin === NiveauSuperAdmin.PRINCIPAL) {
      throw new ConflictException(
        'Le super admin principal ne peut pas être désactivé. Transmettez d’abord ce titre.',
      );
    }
    if (!utilisateur.actif) return this.versReponse(utilisateur);

    await this.notifications.executerEtNotifier(
      (tx) => tx.utilisateur.update({ where: { id }, data: { actif: false } }),
      () => ({
        type: 'UTILISATEUR_MODIFIE',
        ressourceId: String(id),
        libelle: utilisateur.nom,
        payload: { champsModifies: ['actif'], actif: false },
      }),
    );
    await this.sessions.revoquerToutesSessions(id);

    if (utilisateur.keycloakId !== null) {
      try {
        await this.keycloak.desactiverUtilisateur(utilisateur.keycloakId);
        await this.keycloak.fermerSessions(utilisateur.keycloakId);
      } catch (erreur: unknown) {
        this.logger.warn(
          `Désactivation Keycloak incomplète pour l’utilisateur ${id}: ${
            erreur instanceof Error ? erreur.message : String(erreur)
          }`,
        );
      }
    }
    return await this.obtenir(id);
  }

  /**
   * Réactive l'identité Keycloak puis le compte local, et enregistre la notification
   * `UTILISATEUR_MODIFIE`. Sans effet si le compte est déjà actif.
   *
   * @throws NotFoundException si l'utilisateur n'existe pas.
   * @throws ForbiddenException si le compte est protégé, ou s'il a des droits et que
   * l'acteur n'est pas super admin : le réactiver revient à redonner ces droits.
   * @throws BadGatewayException si Keycloak ne répond pas correctement.
   */
  async reactiver(acteur: Acteur, id: number): Promise<UtilisateurResponseDto> {
    const utilisateur = await this.trouverOuEchouer(id);
    verifierCompteProtege(acteur, utilisateur);
    if (utilisateur.actif) return this.versReponse(utilisateur);
    if (acteur.superAdmin === null) {
      const droits = await this.prisma.utilisateur.findUniqueOrThrow({
        where: { id },
        select: COMPTE_DROITS,
      });
      if (aDesDroits(droits)) {
        throw new ForbiddenException(
          'Ce compte a des droits : seul un super admin peut le réactiver.',
        );
      }
    }

    if (utilisateur.keycloakId !== null) {
      try {
        await this.keycloak.activerUtilisateur(utilisateur.keycloakId);
      } catch (erreur: unknown) {
        this.traduireErreurKeycloak(erreur);
      }
    }
    await this.notifications.executerEtNotifier(
      (tx) => tx.utilisateur.update({ where: { id }, data: { actif: true } }),
      () => ({
        type: 'UTILISATEUR_MODIFIE',
        ressourceId: String(id),
        libelle: utilisateur.nom,
        payload: { champsModifies: ['actif'], actif: true },
      }),
    );
    return await this.obtenir(id);
  }

  /** Enregistre la notification `UTILISATEUR_MODIFIE` dans la transaction fournie. */
  private async notifierModification(
    tx: Prisma.TransactionClient,
    id: number,
    champsModifies: string[],
  ): Promise<void> {
    const { nom } = await tx.utilisateur.findUniqueOrThrow({
      where: { id },
      select: { nom: true },
    });
    await this.notifications.enregistrer(
      { type: 'UTILISATEUR_MODIFIE', ressourceId: String(id), libelle: nom, payload: { champsModifies } },
      tx,
    );
  }

  /** Charge l'utilisateur avec ses relations, sinon lève `NotFoundException`. */
  private async trouverOuEchouer(
    id: number,
  ): Promise<UtilisateurAvecRelations> {
    const utilisateur = await this.prisma.utilisateur.findUnique({
      where: { id },
      select: UTILISATEUR_SELECT,
    });
    if (utilisateur === null) {
      throw new NotFoundException(`L’utilisateur ${id} est introuvable.`);
    }
    return utilisateur;
  }

  /**
   * Refuse d'accorder des droits à un compte désactivé ou dont la dernière
   * invitation a échoué ou été annulée : sinon une réactivation lui rendrait des
   * droits sans nouveau contrôle. Retirer des droits reste toujours possible.
   *
   * @throws ConflictException dans ces deux cas.
   */
  private async verifierPeutRecevoirDesDroits(id: number): Promise<void> {
    const utilisateur = await this.prisma.utilisateur.findUniqueOrThrow({
      where: { id },
      select: {
        actif: true,
        invitationsRecues: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { statut: true },
        },
      },
    });
    if (!utilisateur.actif) {
      throw new ConflictException(
        'Impossible d’attribuer des droits à un compte désactivé. Réactivez-le d’abord.',
      );
    }
    const derniere = utilisateur.invitationsRecues[0]?.statut;
    if (derniere === StatutInvitation.ECHEC || derniere === StatutInvitation.ANNULEE) {
      throw new ConflictException(
        'Impossible d’attribuer des droits : l’invitation de ce compte a échoué ou a été annulée. Renvoyez-la d’abord.',
      );
    }
  }

  /**
   * Vérifie que l'utilisateur existe et que l'acteur peut changer ses droits. Un
   * super admin peut changer les siens.
   */
  private async verifierDroitsModifiables(acteur: Acteur, id: number): Promise<void> {
    const cible = await this.prisma.utilisateur.findUnique({
      where: { id },
      select: { id: true, superAdmin: true },
    });
    if (cible === null) {
      throw new NotFoundException(`L’utilisateur ${id} est introuvable.`);
    }
    verifierCompteProtege(acteur, cible, { soiMeme: true });
  }

  /** Charge les rôles par code (dédoublonnés, en majuscules) ; lève `BadRequestException` si l'un est inconnu ou inactif. */
  private async chargerRoles(codes: string[]): Promise<RoleAssigne[]> {
    const uniques = [...new Set(codes.map((code) => code.trim().toUpperCase()))];
    if (uniques.length === 0) return [];

    const roles = await this.prisma.role.findMany({
      where: { code: { in: uniques } },
      select: {
        id: true,
        code: true,
        actif: true,
      },
    });
    const parCode = new Map(roles.map((role) => [role.code, role]));
    const inconnus = uniques.filter((code) => !parCode.has(code));
    if (inconnus.length > 0) {
      throw new BadRequestException(
        `Rôles inconnus: ${inconnus.join(', ')}.`,
      );
    }
    const inactifs = roles
      .filter((role) => !role.actif)
      .map((role) => role.code);
    if (inactifs.length > 0) {
      throw new BadRequestException(`Rôles inactifs: ${inactifs.join(', ')}.`);
    }
    return roles;
  }

  /** Charge les groupes par identifiant (dédoublonnés) ; lève `BadRequestException` si l'un est inconnu ou inactif. */
  private async chargerGroupes(identifiants: number[]): Promise<
    { id: number }[]
  > {
    const uniques = [...new Set(identifiants)];
    if (uniques.length === 0) return [];

    const groupes = await this.prisma.groupe.findMany({
      where: { id: { in: uniques } },
      select: { id: true, actif: true },
    });
    const trouves = new Set(groupes.map(({ id }) => id));
    const inconnus = uniques.filter((id) => !trouves.has(id));
    if (inconnus.length > 0) {
      throw new BadRequestException(
        `Groupes inconnus: ${inconnus.join(', ')}.`,
      );
    }
    const inactifs = groupes.filter(({ actif }) => !actif).map(({ id }) => id);
    if (inactifs.length > 0) {
      throw new BadRequestException(
        `Groupes inactifs: ${inactifs.join(', ')}.`,
      );
    }
    return groupes;
  }

  /** Découpe le filtre de rôles (séparés par des virgules) ; lève `BadRequestException` s'il est vide. */
  private analyserRolesFiltre(valeur?: string): string[] | undefined {
    if (valeur === undefined) return undefined;
    const roles = [
      ...new Set(
        valeur
          .split(',')
          .map((role) => role.trim().toUpperCase())
          .filter((role) => role.length > 0),
      ),
    ];
    if (roles.length === 0) {
      throw new BadRequestException(
        'Le filtre role doit contenir au moins un code de rôle.',
      );
    }
    return roles;
  }

  /** Remet dans Keycloak les valeurs d'origine des champs modifiés ; un échec est seulement journalisé. */
  private async restaurerIdentiteKeycloak(
    keycloakId: string,
    existant: { email: string | null; nom: string },
    champsModifies: { email?: string; firstName?: string },
  ): Promise<void> {
    const restauration: {
      email?: string;
      username?: string;
      firstName?: string;
    } = {};
    if (champsModifies.email !== undefined && existant.email !== null) {
      restauration.email = existant.email;
      restauration.username = existant.email;
    }
    if (champsModifies.firstName !== undefined) {
      restauration.firstName = existant.nom;
    }
    if (Object.keys(restauration).length === 0) return;

    try {
      await this.keycloak.mettreAJourUtilisateur(keycloakId, restauration);
    } catch (erreur: unknown) {
      this.logger.warn(
        `Restauration Keycloak impossible après échec local: ${
          erreur instanceof Error ? erreur.message : String(erreur)
        }`,
      );
    }
  }

  /** Traduit une erreur Keycloak : 409 donne `ConflictException`, le reste `BadGatewayException`. */
  private traduireErreurKeycloak(erreur: unknown): never {
    if (erreur instanceof KeycloakAdminError) {
      if (erreur.status === 409) {
        throw new ConflictException(
          'Cette adresse e-mail est déjà utilisée dans Keycloak.',
        );
      }
      throw new BadGatewayException(
        'Keycloak n’a pas pu traiter la demande. Réessayez plus tard.',
      );
    }
    throw erreur;
  }

  /** Indique si l'erreur est une erreur Prisma connue portant ce code. */
  private estErreurPrisma(erreur: unknown, code: string): boolean {
    return (
      erreur instanceof Prisma.PrismaClientKnownRequestError &&
      erreur.code === code
    );
  }

  /** Convertit un utilisateur et ses relations en DTO de réponse. */
  private versReponse(
    utilisateur: UtilisateurAvecRelations,
  ): UtilisateurResponseDto {
    return {
      id: utilisateur.id,
      keycloakId: utilisateur.keycloakId,
      nom: utilisateur.nom,
      email: utilisateur.email,
      actif: utilisateur.actif,
      superAdmin: utilisateur.superAdmin,
      premiereConnexionLe: utilisateur.premiereConnexionLe,
      compteCree:
        utilisateur.premiereConnexionLe !== null || utilisateur.invitationsRecues.length > 0,
      profil: utilisateur.profil,
      roles: utilisateur.roles.map(({ role }) => ({
        id: role.id,
        code: role.code,
        nom: role.nom,
      })),
      groupes: utilisateur.groupes.map(({ groupe }) => ({
        id: groupe.id,
        code: groupe.code,
        nom: groupe.nom,
        type: groupe.type,
      })),
      createdAt: utilisateur.createdAt,
      updatedAt: utilisateur.updatedAt,
      version: versionDe(utilisateur.updatedAt),
    };
  }
}
