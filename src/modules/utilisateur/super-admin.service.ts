import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { NiveauSuperAdmin } from '../../generated/prisma/enums.js';
import type { TypeNotification } from '../notification/notification.registry.js';
import { NotificationService } from '../notification/notification.service.js';
import type { Acteur } from '../securite/authorization/super-admin.js';

const CIBLE_SELECT = {
  id: true,
  nom: true,
  email: true,
  actif: true,
  superAdmin: true,
  premiereConnexionLe: true,
} as const;

type Cible = Prisma.UtilisateurGetPayload<{ select: typeof CIBLE_SELECT }>;

/**
 * Titre de super admin : le nommer, le retirer, transmettre celui de principal.
 * Seul le principal en place agit. Chaque action est journalisée et notifiée à la
 * personne concernée et aux autres super admins.
 */
@Injectable()
export class SuperAdminService {
  constructor(private readonly notifications: NotificationService) {}

  /**
   * Nomme un super admin.
   *
   * @param confirmation - E-mail de la personne, saisi pour confirmer.
   * @throws BadRequestException si l'e-mail saisi n'est pas le sien.
   * @throws ConflictException si elle l'est déjà, si son compte est désactivé ou si
   * elle ne s'est jamais connectée.
   */
  async nommer(acteur: Acteur, id: number, confirmation: string): Promise<void> {
    await this.executer('SUPER_ADMIN_NOMME', acteur, id, async (tx, cible) => {
      if (cible.superAdmin !== null) {
        throw new ConflictException('Cette personne est déjà super admin.');
      }
      this.verifierConfirmation(cible, confirmation);
      if (!cible.actif) {
        throw new ConflictException('Ce compte est désactivé. Réactivez-le d’abord.');
      }
      if (cible.premiereConnexionLe === null) {
        throw new ConflictException(
          'Cette personne ne s’est jamais connectée. Vous pourrez la nommer après sa première connexion.',
        );
      }
      await this.definir(tx, id, NiveauSuperAdmin.SIMPLE);
    });
  }

  /**
   * Retire le titre ; le compte, ses rôles et ses groupes ne changent pas.
   *
   * @throws ConflictException si la personne n'est pas super admin, ou si c'est le principal.
   */
  async retirer(acteur: Acteur, id: number): Promise<void> {
    await this.executer('SUPER_ADMIN_RETIRE', acteur, id, async (tx, cible) => {
      if (cible.superAdmin === NiveauSuperAdmin.PRINCIPAL) {
        throw new ConflictException(
          'Le titre de super admin principal ne se retire pas : transmettez-le.',
        );
      }
      if (cible.superAdmin === null) {
        throw new ConflictException('Cette personne n’est pas super admin.');
      }
      await this.definir(tx, id, null);
    });
  }

  /**
   * Transmet le titre de principal à un super admin ; l'ancien principal le reste, simple.
   *
   * @param confirmation - E-mail de la personne, saisi pour confirmer.
   * @throws BadRequestException si l'e-mail saisi n'est pas le sien.
   * @throws ConflictException si elle n'est pas super admin, ou si son compte est désactivé.
   */
  async transmettre(acteur: Acteur, id: number, confirmation: string): Promise<void> {
    await this.executer('SUPER_ADMIN_TRANSMIS', acteur, id, async (tx, cible) => {
      if (cible.superAdmin === NiveauSuperAdmin.PRINCIPAL) {
        throw new ConflictException('Vous êtes déjà le super admin principal.');
      }
      if (cible.superAdmin === null) {
        throw new ConflictException(
          'Le titre ne se transmet qu’à un super admin. Nommez d’abord cette personne.',
        );
      }
      this.verifierConfirmation(cible, confirmation);
      if (!cible.actif) {
        throw new ConflictException('Ce compte est désactivé. Réactivez-le d’abord.');
      }
      // Dans cet ordre : l'index unique n'admet jamais deux principaux.
      await this.definir(tx, acteur.id, NiveauSuperAdmin.SIMPLE);
      await this.definir(tx, id, NiveauSuperAdmin.PRINCIPAL);
    });
  }

  /**
   * Exécute l'action et sa notification dans une transaction, une fois l'acteur
   * confirmé comme principal en place. La ligne du principal est verrouillée
   * d'abord : de deux actions simultanées, la seconde voit le résultat de la première.
   */
  private async executer(
    type: TypeNotification,
    acteur: Acteur,
    id: number,
    action: (tx: Prisma.TransactionClient, cible: Cible) => Promise<void>,
  ): Promise<void> {
    await this.notifications.executerEtNotifier(
      async (tx) => {
        const [principal] = await tx.$queryRaw<{ id: number }[]>`
          SELECT "id" FROM "utilisateur"."utilisateur"
          WHERE "super_admin" = 'principal' FOR NO KEY UPDATE`;
        if (principal?.id !== acteur.id) {
          throw new ForbiddenException('Action réservée au super admin principal.');
        }
        await tx.$queryRaw`
          SELECT 1 FROM "utilisateur"."utilisateur" WHERE "id" = ${id} FOR NO KEY UPDATE`;
        const cible = await tx.utilisateur.findUnique({ where: { id }, select: CIBLE_SELECT });
        if (cible === null) {
          throw new NotFoundException(`L’utilisateur ${id} est introuvable.`);
        }
        await action(tx, cible);
        const superAdmins = await tx.utilisateur.findMany({
          where: { superAdmin: { not: null }, actif: true },
          select: { id: true },
        });
        return { nom: cible.nom, cibles: [id, ...superAdmins.map((u) => u.id)] };
      },
      ({ nom, cibles }) => ({
        type,
        acteurId: acteur.id,
        ressourceId: String(id),
        libelle: nom,
        cibles,
      }),
    );
  }

  private definir(tx: Prisma.TransactionClient, id: number, superAdmin: NiveauSuperAdmin | null) {
    return tx.utilisateur.update({ where: { id }, data: { superAdmin }, select: { id: true } });
  }

  /** Refuse si l'e-mail saisi n'est pas celui de la personne visée. */
  private verifierConfirmation(cible: Cible, confirmation: string): void {
    if (cible.email === null || confirmation.trim().toLowerCase() !== cible.email.toLowerCase()) {
      throw new BadRequestException(
        'L’adresse e-mail saisie ne correspond pas à celle de cette personne.',
      );
    }
  }
}
