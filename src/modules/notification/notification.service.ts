import { Injectable, Optional } from '@nestjs/common';
import { env } from '../../common/settings/env.validator.js';
import { AuditContextService } from '../../infrastructure/audit/audit-context.service.js';
import { CategorieNotification, Prisma } from '../../generated/prisma/client.js';
import type { DbClient } from '../../infrastructure/prisma/db-client.type.js';
import { PERMISSIONS_SUPER_ADMIN } from '../securite/authorization/super-admin.js';
import { PrismaService } from '../../infrastructure/prisma/prisma.service.js';
import { NotificationRelaisService } from './notification-relais.service.js';
import { definitionDe, rendre, type TypeNotification } from './notification.registry.js';

/** Champs effectivement fournis dans une modification partielle. */
export function champsFournis(entree: object): string[] {
  return Object.entries(entree)
    .filter(([, valeur]) => valeur !== undefined)
    .map(([champ]) => champ);
}

/** Ce qu'une action produit, une fois la ressource et les cibles connues. */
export interface EvenementNotification {
  type: TypeNotification;
  /** Par défaut, l'utilisateur de la requête (contexte d'audit). */
  acteurId?: number;
  ressourceId?: string;
  libelle?: string;
  /** Destinataires nommés (catégorie CIBLEE). */
  cibles?: Iterable<number>;
  payload?: Record<string, unknown>;
}

/**
 * Usage dans un cas d'usage :
 *
 *   await this.prisma.$transaction(async (tx) => {
 *     const agent = await tx.agent.create(...);
 *     await this.notifications.enregistrer({ type: 'AGENT_CREE', ... }, tx);
 *   });
 *   this.notifications.publier();
 *
 * L'écriture dans la transaction garantit qu'aucune action validée ne perd
 * sa notification ; `publier()` après le COMMIT la pousse sans attendre le
 * minuteur du relais.
 */
@Injectable()
export class NotificationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly relais: NotificationRelaisService,
    @Optional() private readonly audit?: AuditContextService,
  ) {}

  /**
   * Résout les destinataires et écrit la notification avec leur statut
   * NON_LUE. L'auteur de l'action est exclu. Ne crée rien sans destinataire.
   * Passer la transaction du cas d'usage dans `client`.
   */
  async enregistrer(
    evenement: EvenementNotification,
    client: DbClient = this.prisma,
  ): Promise<bigint | null> {
    evenement = { ...evenement, acteurId: evenement.acteurId ?? this.audit?.getActorId() };
    const def = definitionDe(evenement.type);
    if (def === undefined) {
      throw new Error(`Type de notification inconnu : ${evenement.type}`);
    }

    const destinataires = new Set<number>(evenement.cibles ?? []);
    if (def.cible.categorie === CategorieNotification.PERMISSION) {
      for (const id of await this.detenteurs(client, def.cible.permission)) {
        destinataires.add(id);
      }
    }
    if (evenement.acteurId !== undefined) destinataires.delete(evenement.acteurId);
    if (destinataires.size === 0) return null;

    const acteur =
      evenement.acteurId === undefined
        ? null
        : await client.utilisateur.findUnique({
            where: { id: evenement.acteurId },
            select: { nom: true },
          });
    const payload = {
      ...evenement.payload,
      ...(evenement.libelle === undefined ? {} : { libelle: evenement.libelle }),
    };
    const contexte = {
      ...payload,
      acteur: acteur?.nom ?? 'Le système',
      libelle: evenement.libelle ?? '',
    };

    const notification = await client.notification.create({
      data: {
        type: evenement.type,
        action: def.action,
        niveau: def.niveau,
        categorie: def.cible.categorie,
        permissionCible:
          def.cible.categorie === CategorieNotification.PERMISSION
            ? def.cible.permission
            : null,
        ressourceType: def.ressourceType,
        ressourceId: evenement.ressourceId ?? null,
        cliquable: def.cliquable && evenement.ressourceId !== undefined,
        titre: rendre(def.titre, contexte).slice(0, 255),
        message: rendre(def.message, contexte),
        payload: payload as Prisma.InputJsonObject,
        acteurId: evenement.acteurId ?? null,
        destinataires: {
          createMany: {
            data: [...destinataires].map((utilisateurId) => ({ utilisateurId })),
          },
        },
      },
      select: { id: true },
    });
    return notification.id;
  }

  /** Utilisateurs actifs qui tiennent la permission : par rôle direct, par groupe ou par le titre de super admin. */
  private async detenteurs(client: DbClient, permission: string): Promise<number[]> {
    const rolePorteur = {
      actif: true,
      permissions: { some: { permission: { code: permission } } },
    };
    const lignes = await client.utilisateur.findMany({
      where: {
        actif: true,
        OR: [
          ...((PERMISSIONS_SUPER_ADMIN as readonly string[]).includes(permission)
            ? [{ superAdmin: { not: null } }]
            : []),
          { roles: { some: { role: rolePorteur } } },
          {
            groupes: {
              some: { groupe: { actif: true, roles: { some: { role: rolePorteur } } } },
            },
          },
        ],
      },
      select: { id: true },
    });
    return lignes.map((l) => l.id);
  }

  /**
   * Raccourci pour un cas d'usage sans transaction propre : exécute `action`
   * et écrit sa notification dans une même transaction, puis publie après le
   * COMMIT. `evenement` reçoit le résultat ; `null` = rien à notifier.
   */
  async executerEtNotifier<T>(
    action: (tx: Prisma.TransactionClient) => Promise<T>,
    evenement: (resultat: T) => EvenementNotification | null,
  ): Promise<T> {
    const resultat = await this.prisma.$transaction(
      async (tx) => {
        const r = await action(tx);
        const e = evenement(r);
        if (e !== null) await this.enregistrer(e, tx);
        return r;
      },
      { maxWait: env.TRANSACTION_MAX_WAIT, timeout: env.TRANSACTION_TIMEOUT },
    );
    this.publier();
    return resultat;
  }

  /** À appeler après le COMMIT : publie sans attendre le relais de secours. */
  publier(): void {
    this.relais.declencher();
  }
}
