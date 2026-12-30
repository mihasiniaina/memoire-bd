import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import {
  CreerRoleDto,
  DefinirPermissionsRoleDto,
  ModifierRoleDto,
  type RoleResponseDto,
} from './dtos/role.dto.js';
import { NotificationService, champsFournis } from '../../notification/notification.service.js';

const ROLE_INCLUDE = {
  permissions: {
    select: {
      permission: {
        select: {
          id: true,
          code: true,
          nom: true,
          description: true,
          module: true,
        },
      },
    },
    orderBy: { permission: { code: 'asc' } },
  },
  _count: {
    select: {
      utilisateurs: true,
      groupes: true,
    },
  },
} as const;

type RoleAvecDetails = Prisma.RoleGetPayload<{ include: typeof ROLE_INCLUDE }>;

/** Gestion des rôles métier ; chaque écriture enregistre une notification. */
@Injectable()
export class RolesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationService,
  ) {}

  /** Liste les rôles, rôles système en premier puis par code. */
  async lister(): Promise<RoleResponseDto[]> {
    const roles = await this.prisma.role.findMany({
      include: ROLE_INCLUDE,
      orderBy: [{ estSysteme: 'desc' }, { code: 'asc' }],
    });
    return roles.map((role) => this.versReponse(role));
  }

  /**
   * Renvoie un rôle avec ses permissions et ses compteurs d'attribution.
   *
   * @throws NotFoundException si le rôle n'existe pas.
   */
  async obtenir(id: number): Promise<RoleResponseDto> {
    const role = await this.prisma.role.findUnique({
      where: { id },
      include: ROLE_INCLUDE,
    });
    if (role === null) {
      throw new NotFoundException(`Le rôle ${id} est introuvable.`);
    }
    return this.versReponse(role);
  }

  /**
   * Crée un rôle et enregistre la notification `ROLE_CREE`.
   *
   * @param donnees - Code, nom et description.
   * @throws ConflictException si le code existe déjà.
   */
  async creer(donnees: CreerRoleDto): Promise<RoleResponseDto> {
    try {
      const role = await this.notifications.executerEtNotifier(
        (tx) =>
          tx.role.create({
            data: {
              code: donnees.code,
              nom: donnees.nom,
              description: donnees.description,
            },
            select: { id: true },
          }),
        (r) => ({
        type: 'ROLE_CREE',
        ressourceId: String(r.id),
        libelle: donnees.nom,
      }),
      );
      return await this.obtenir(role.id);
    } catch (erreur: unknown) {
      if (this.estErreurPrisma(erreur, 'P2002')) {
        throw new ConflictException(
          `Le code de rôle « ${donnees.code} » existe déjà.`,
        );
      }
      throw erreur;
    }
  }

  /**
   * Modifie un rôle et enregistre la notification `ROLE_MODIFIE` avec les champs fournis.
   *
   * @param id - Identifiant du rôle.
   * @param donnees - Champs à modifier (au moins un).
   * @throws BadRequestException si aucun champ n'est fourni.
   * @throws NotFoundException si le rôle n'existe pas.
   * @throws ForbiddenException pour une tentative de désactivation d'un rôle système.
   */
  async modifier(
    id: number,
    donnees: ModifierRoleDto,
  ): Promise<RoleResponseDto> {
    if (
      donnees.nom === undefined &&
      donnees.description === undefined &&
      donnees.actif === undefined
    ) {
      throw new BadRequestException(
        'Au moins un champ doit être fourni pour modifier le rôle.',
      );
    }

    const existant = await this.prisma.role.findUnique({
      where: { id },
      select: { estSysteme: true },
    });
    if (existant === null) {
      throw new NotFoundException(`Le rôle ${id} est introuvable.`);
    }
    if (existant.estSysteme && donnees.actif === false) {
      throw new ForbiddenException('Un rôle système ne peut pas être désactivé.');
    }

    const role = await this.notifications.executerEtNotifier(
      (tx) =>
        tx.role.update({
          where: { id },
          data: {
            nom: donnees.nom,
            description: donnees.description,
            actif: donnees.actif,
          },
          select: { id: true, nom: true },
        }),
      (r) => ({
        type: 'ROLE_MODIFIE',
        ressourceId: String(r.id),
        libelle: r.nom,
        payload: { champsModifies: champsFournis(donnees) },
      }),
    );
    return await this.obtenir(role.id);
  }

  /**
   * Remplace toutes les permissions du rôle dans une transaction et enregistre
   * la notification `ROLE_MODIFIE`. N'écrit que les différences : le journal ne
   * garde que les permissions réellement ajoutées ou retirées.
   *
   * @param id - Identifiant du rôle.
   * @param donnees - Codes des permissions à attribuer.
   * @throws NotFoundException si le rôle n'existe pas.
   * @throws ForbiddenException si le rôle est un rôle système.
   * @throws BadRequestException si un code de permission est inconnu.
   */
  async definirPermissions(
    id: number,
    donnees: DefinirPermissionsRoleDto,
  ): Promise<RoleResponseDto> {
    const role = await this.prisma.role.findUnique({
      where: { id },
      select: { estSysteme: true, nom: true },
    });
    if (role === null) {
      throw new NotFoundException(`Le rôle ${id} est introuvable.`);
    }
    if (role.estSysteme) {
      throw new ForbiddenException(
        'Les permissions d’un rôle système ne peuvent pas être modifiées.',
      );
    }

    const permissions = await this.prisma.permission.findMany({
      where: { code: { in: donnees.permissions } },
      select: { id: true, code: true },
    });
    const codesTrouves = new Set(permissions.map(({ code }) => code));
    const inconnues = donnees.permissions.filter(
      (code) => !codesTrouves.has(code),
    );
    if (inconnues.length > 0) {
      throw new BadRequestException(
        `Permissions inconnues: ${inconnues.join(', ')}.`,
      );
    }

    await this.prisma.$transaction(async (transaction) => {
      await transaction.rolePermission.deleteMany({
        where: { roleId: id, permissionId: { notIn: permissions.map((p) => p.id) } },
      });
      await transaction.rolePermission.createMany({
        data: permissions.map(({ id: permissionId }) => ({ roleId: id, permissionId })),
        skipDuplicates: true,
      });
      await this.notifications.enregistrer(
        {
          type: 'ROLE_MODIFIE',
          ressourceId: String(id),
          libelle: role.nom,
          payload: { champsModifies: ['permissions'] },
        },
        transaction,
      );
    });
    this.notifications.publier();

    return await this.obtenir(id);
  }

  /**
   * Supprime un rôle et enregistre la notification `ROLE_SUPPRIME`.
   *
   * @throws NotFoundException si le rôle n'existe pas.
   * @throws ForbiddenException si le rôle est un rôle système.
   * @throws ConflictException s'il est encore attribué à des utilisateurs ou à des groupes.
   */
  async supprimer(id: number): Promise<void> {
    const role = await this.prisma.role.findUnique({
      where: { id },
      select: {
        estSysteme: true,
        nom: true,
        _count: { select: { utilisateurs: true, groupes: true } },
      },
    });
    if (role === null) {
      throw new NotFoundException(`Le rôle ${id} est introuvable.`);
    }
    if (role.estSysteme) {
      throw new ForbiddenException('Un rôle système ne peut pas être supprimé.');
    }
    if (role._count.utilisateurs > 0 || role._count.groupes > 0) {
      throw new ConflictException(
        'Ce rôle est encore attribué à des utilisateurs ou à des groupes.',
      );
    }
    await this.notifications.executerEtNotifier(
      (tx) => tx.role.delete({ where: { id } }),
      () => ({
        type: 'ROLE_SUPPRIME',
        ressourceId: String(id),
        libelle: role.nom,
      }),
    );
  }

  /** Convertit un rôle chargé avec ses détails en DTO de réponse. */
  private versReponse(role: RoleAvecDetails): RoleResponseDto {
    return {
      id: role.id,
      code: role.code,
      nom: role.nom,
      description: role.description,
      estSysteme: role.estSysteme,
      actif: role.actif,
      permissions: role.permissions.map(({ permission }) => permission),
      nombreUtilisateurs: role._count.utilisateurs,
      nombreGroupes: role._count.groupes,
      createdAt: role.createdAt,
      updatedAt: role.updatedAt,
    };
  }

  /** Indique si l'erreur est une erreur Prisma connue portant ce code. */
  private estErreurPrisma(erreur: unknown, code: string): boolean {
    return (
      erreur instanceof Prisma.PrismaClientKnownRequestError &&
      erreur.code === code
    );
  }
}

export type { RoleAvecDetails };
