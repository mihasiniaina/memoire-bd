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

@Injectable()
export class RolesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationService,
  ) {}

  async lister(): Promise<RoleResponseDto[]> {
    const roles = await this.prisma.role.findMany({
      include: ROLE_INCLUDE,
      orderBy: [{ estSysteme: 'desc' }, { code: 'asc' }],
    });
    return roles.map((role) => this.versReponse(role));
  }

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
      await transaction.rolePermission.deleteMany({ where: { roleId: id } });
      if (permissions.length > 0) {
        await transaction.rolePermission.createMany({
          data: permissions.map(({ id: permissionId }) => ({
            roleId: id,
            permissionId,
          })),
        });
      }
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

  private estErreurPrisma(erreur: unknown, code: string): boolean {
    return (
      erreur instanceof Prisma.PrismaClientKnownRequestError &&
      erreur.code === code
    );
  }
}

export type { RoleAvecDetails };
