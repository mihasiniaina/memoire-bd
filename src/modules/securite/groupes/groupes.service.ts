import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import {
  CreerGroupeDto,
  DefinirMembresGroupeDto,
  DefinirRolesGroupeDto,
  type GroupeDetailResponseDto,
  type GroupeResponseDto,
  ModifierGroupeDto,
} from './dtos/groupe.dto.js';
import { verifierCompteProtege, type Acteur } from '../authorization/super-admin.js';
import { NotificationService, champsFournis } from '../../notification/notification.service.js';

const GROUPE_INCLUDE = {
  roles: {
    select: {
      role: { select: { id: true, code: true, nom: true } },
    },
    orderBy: { role: { code: 'asc' } },
  },
  _count: { select: { membres: true } },
} as const;

const GROUPE_DETAIL_INCLUDE = {
  ...GROUPE_INCLUDE,
  membres: {
    select: {
      utilisateur: {
        select: { id: true, nom: true, email: true, actif: true },
      },
    },
    orderBy: { utilisateur: { nom: 'asc' } },
  },
} as const;

type GroupeAvecDetails = Prisma.GroupeGetPayload<{
  include: typeof GROUPE_INCLUDE;
}>;
type GroupeAvecMembres = Prisma.GroupeGetPayload<{
  include: typeof GROUPE_DETAIL_INCLUDE;
}>;

/** Gestion des groupes métier ; chaque écriture enregistre une notification. */
@Injectable()
export class GroupesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationService,
  ) {}

  /** Liste les groupes avec leurs rôles et leur nombre de membres. */
  async lister(): Promise<GroupeResponseDto[]> {
    const groupes = await this.prisma.groupe.findMany({
      include: GROUPE_INCLUDE,
      orderBy: [{ type: 'asc' }, { code: 'asc' }],
    });
    return groupes.map((groupe) => this.versReponse(groupe));
  }

  /**
   * Renvoie un groupe avec ses rôles et ses membres triés par nom.
   *
   * @throws NotFoundException si le groupe n'existe pas.
   */
  async obtenir(id: number): Promise<GroupeDetailResponseDto> {
    const groupe = await this.prisma.groupe.findUnique({
      where: { id },
      include: GROUPE_DETAIL_INCLUDE,
    });
    if (groupe === null) {
      throw new NotFoundException(`Le groupe ${id} est introuvable.`);
    }
    return this.versDetail(groupe);
  }

  /**
   * Crée un groupe et enregistre la notification `GROUPE_CREE`.
   *
   * @param donnees - Code, nom, description et type.
   * @throws ConflictException si le code existe déjà.
   */
  async creer(donnees: CreerGroupeDto): Promise<GroupeDetailResponseDto> {
    try {
      const groupe = await this.notifications.executerEtNotifier(
        (tx) =>
          tx.groupe.create({
            data: {
              code: donnees.code,
              nom: donnees.nom,
              description: donnees.description,
              type: donnees.type,
            },
            select: { id: true },
          }),
        (g) => ({
        type: 'GROUPE_CREE',
        ressourceId: String(g.id),
        libelle: donnees.nom,
      }),
      );
      return await this.obtenir(groupe.id);
    } catch (erreur: unknown) {
      if (this.estErreurPrisma(erreur, 'P2002')) {
        throw new ConflictException(
          `Le code de groupe « ${donnees.code} » existe déjà.`,
        );
      }
      throw erreur;
    }
  }

  /**
   * Modifie un groupe et enregistre la notification `GROUPE_MODIFIE` avec les champs fournis.
   *
   * @param id - Identifiant du groupe.
   * @param donnees - Champs à modifier (au moins un).
   * @throws BadRequestException si aucun champ n'est fourni.
   * @throws NotFoundException si le groupe n'existe pas.
   */
  async modifier(
    id: number,
    donnees: ModifierGroupeDto,
  ): Promise<GroupeDetailResponseDto> {
    if (
      donnees.nom === undefined &&
      donnees.description === undefined &&
      donnees.type === undefined &&
      donnees.actif === undefined
    ) {
      throw new BadRequestException(
        'Au moins un champ doit être fourni pour modifier le groupe.',
      );
    }
    try {
      await this.notifications.executerEtNotifier(
        (tx) =>
          tx.groupe.update({
            where: { id },
            data: {
              nom: donnees.nom,
              description: donnees.description,
              type: donnees.type,
              actif: donnees.actif,
            },
            select: { nom: true },
          }),
        (g) => ({
        type: 'GROUPE_MODIFIE',
        ressourceId: String(id),
        libelle: g.nom,
        payload: { champsModifies: champsFournis(donnees) },
      }),
      );
    } catch (erreur: unknown) {
      if (this.estErreurPrisma(erreur, 'P2025')) {
        throw new NotFoundException(`Le groupe ${id} est introuvable.`);
      }
      throw erreur;
    }
    return await this.obtenir(id);
  }

  /**
   * Remplace tous les rôles du groupe dans une transaction et enregistre
   * la notification `GROUPE_MODIFIE`.
   *
   * @param id - Identifiant du groupe.
   * @param donnees - Codes des rôles à attribuer.
   * @throws NotFoundException si le groupe n'existe pas.
   * @throws BadRequestException si un rôle est inconnu ou inactif.
   */
  async definirRoles(
    id: number,
    donnees: DefinirRolesGroupeDto,
  ): Promise<GroupeDetailResponseDto> {
    await this.verifierGroupe(id);

    const roles = await this.prisma.role.findMany({
      where: { code: { in: donnees.roles } },
      select: { id: true, code: true, actif: true },
    });
    const rolesParCode = new Map(roles.map((role) => [role.code, role]));
    const inconnus = donnees.roles.filter(
      (code) => !rolesParCode.has(code),
    );
    if (inconnus.length > 0) {
      throw new BadRequestException(
        `Rôles inconnus: ${inconnus.join(', ')}.`,
      );
    }
    const inactifs = roles.filter((role) => !role.actif).map((role) => role.code);
    if (inactifs.length > 0) {
      throw new BadRequestException(
        `Rôles inactifs: ${inactifs.join(', ')}.`,
      );
    }

    await this.prisma.$transaction(async (transaction) => {
      // N'écrit que les différences : le journal ne garde que les vrais changements.
      await transaction.groupeRole.deleteMany({
        where: { groupeId: id, roleId: { notIn: roles.map((r) => r.id) } },
      });
      await transaction.groupeRole.createMany({
        data: roles.map(({ id: roleId }) => ({ groupeId: id, roleId })),
        skipDuplicates: true,
      });
      const { nom } = await transaction.groupe.findUniqueOrThrow({
        where: { id },
        select: { nom: true },
      });
      await this.notifications.enregistrer(
        {
          type: 'GROUPE_MODIFIE',
          ressourceId: String(id),
          libelle: nom,
          payload: { champsModifies: ['roles'] },
        },
        transaction,
      );
    });
    this.notifications.publier();
    return await this.obtenir(id);
  }

  /**
   * Remplace tous les membres du groupe dans une transaction et enregistre
   * la notification `GROUPE_MODIFIE`. N'écrit que les différences : le journal ne
   * montre que les personnes réellement ajoutées ou retirées.
   *
   * @param acteur - Super admin qui agit.
   * @param id - Identifiant du groupe.
   * @param donnees - Identifiants des utilisateurs membres.
   * @throws NotFoundException si le groupe n'existe pas.
   * @throws BadRequestException si un utilisateur est inconnu.
   * @throws ForbiddenException si un autre super admin est ajouté ou retiré sans être le principal.
   */
  async definirMembres(
    acteur: Acteur,
    id: number,
    donnees: DefinirMembresGroupeDto,
  ): Promise<GroupeDetailResponseDto> {
    await this.verifierGroupe(id);

    const utilisateurs = await this.prisma.utilisateur.findMany({
      where: { id: { in: donnees.utilisateurs } },
      select: { id: true, superAdmin: true },
    });
    const trouves = new Set(utilisateurs.map(({ id: utilisateurId }) => utilisateurId));
    const inconnus = donnees.utilisateurs.filter(
      (utilisateurId) => !trouves.has(utilisateurId),
    );
    if (inconnus.length > 0) {
      throw new BadRequestException(
        `Utilisateurs inconnus: ${inconnus.join(', ')}.`,
      );
    }

    await this.prisma.$transaction(async (transaction) => {
      const membres = await transaction.groupeMembre.findMany({
        where: { groupeId: id },
        select: { utilisateur: { select: { id: true, superAdmin: true } } },
      });
      const dejaMembres = new Set(membres.map(({ utilisateur }) => utilisateur.id));
      const ajoutes = utilisateurs.filter((u) => !dejaMembres.has(u.id));
      const retires = membres.map((m) => m.utilisateur).filter((u) => !trouves.has(u.id));
      for (const cible of [...ajoutes, ...retires]) {
        verifierCompteProtege(acteur, cible, { soiMeme: true });
      }
      await transaction.groupeMembre.deleteMany({
        where: { groupeId: id, utilisateurId: { in: retires.map((u) => u.id) } },
      });
      await transaction.groupeMembre.createMany({
        data: ajoutes.map((u) => ({ groupeId: id, utilisateurId: u.id })),
        skipDuplicates: true,
      });
      const { nom } = await transaction.groupe.findUniqueOrThrow({
        where: { id },
        select: { nom: true },
      });
      await this.notifications.enregistrer(
        {
          type: 'GROUPE_MODIFIE',
          ressourceId: String(id),
          libelle: nom,
          payload: { champsModifies: ['membres'] },
        },
        transaction,
      );
    });
    this.notifications.publier();
    return await this.obtenir(id);
  }

  /**
   * Supprime un groupe et enregistre la notification `GROUPE_SUPPRIME`.
   *
   * @throws NotFoundException si le groupe n'existe pas.
   * @throws ConflictException s'il contient encore des membres.
   */
  async supprimer(id: number): Promise<void> {
    const groupe = await this.prisma.groupe.findUnique({
      where: { id },
      select: { nom: true, _count: { select: { membres: true } } },
    });
    if (groupe === null) {
      throw new NotFoundException(`Le groupe ${id} est introuvable.`);
    }
    if (groupe._count.membres > 0) {
      throw new ConflictException(
        'Ce groupe contient encore des membres. Retirez-les avant de supprimer le groupe.',
      );
    }
    await this.notifications.executerEtNotifier(
      (tx) => tx.groupe.delete({ where: { id } }),
      () => ({
        type: 'GROUPE_SUPPRIME',
        ressourceId: String(id),
        libelle: groupe.nom,
      }),
    );
  }

  /** Vérifie que le groupe existe, sinon lève `NotFoundException`. */
  private async verifierGroupe(id: number): Promise<void> {
    const existe = await this.prisma.groupe.count({ where: { id } });
    if (existe === 0) {
      throw new NotFoundException(`Le groupe ${id} est introuvable.`);
    }
  }

  /** Convertit un groupe en DTO de réponse résumé. */
  private versReponse(groupe: GroupeAvecDetails): GroupeResponseDto {
    return {
      id: groupe.id,
      code: groupe.code,
      nom: groupe.nom,
      description: groupe.description,
      type: groupe.type,
      actif: groupe.actif,
      roles: groupe.roles.map(({ role }) => role),
      nombreMembres: groupe._count.membres,
      createdAt: groupe.createdAt,
      updatedAt: groupe.updatedAt,
    };
  }

  /** Convertit un groupe en DTO détaillé avec ses membres. */
  private versDetail(groupe: GroupeAvecMembres): GroupeDetailResponseDto {
    return Object.assign(this.versReponse(groupe), {
      membres: groupe.membres.map(({ utilisateur }) => utilisateur),
    });
  }

  /** Indique si l'erreur est une erreur Prisma connue portant ce code. */
  private estErreurPrisma(erreur: unknown, code: string): boolean {
    return (
      erreur instanceof Prisma.PrismaClientKnownRequestError &&
      erreur.code === code
    );
  }
}
