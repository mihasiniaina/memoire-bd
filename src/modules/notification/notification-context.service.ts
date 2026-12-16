import { Injectable } from '@nestjs/common';
import { ClsService } from 'nestjs-cls';
import type { TypeNotification } from './notification.registry.js';

const CLE = 'notification:contexte';

/** Écriture Prisma faite pendant la requête, capturée par l'extension. */
export interface EcritureCapturee {
  modele: string;
  operation: string;
  identifiant?: string;
  ligne?: Record<string, unknown>;
}

interface ContexteNotification {
  type: TypeNotification;
  ecritures: EcritureCapturee[];
  cibles: Set<number>;
  payload: Record<string, unknown>;
  ressourceId?: string;
  libelle?: string;
  annulee: boolean;
}

/**
 * État de la notification de la requête courante (CLS). L'intercepteur
 * l'ouvre, l'extension Prisma y range les écritures, les services y ajoutent
 * destinataires ciblés et contexte.
 */
@Injectable()
export class NotificationContextService {
  constructor(private readonly cls: ClsService) {}

  ouvrir(type: TypeNotification): void {
    this.cls.set<ContexteNotification>(CLE, {
      type,
      ecritures: [],
      cibles: new Set(),
      payload: {},
      annulee: false,
    });
  }

  courant(): ContexteNotification | undefined {
    if (!this.cls.isActive()) return undefined;
    return this.cls.get<ContexteNotification | undefined>(CLE);
  }

  /** Appelée par l'extension Prisma : sans contexte ouvert, ne fait rien. */
  capturer(ecriture: EcritureCapturee): void {
    this.courant()?.ecritures.push(ecriture);
  }

  /** Ajoute des destinataires nommés (notification CIBLEE). */
  cibler(...utilisateurIds: (number | null | undefined)[]): void {
    const ctx = this.courant();
    for (const id of utilisateurIds) if (id != null) ctx?.cibles.add(id);
  }

  /** Complète le payload (motif, commentaire, champs modifiés…). */
  completer(payload: Record<string, unknown>): void {
    const ctx = this.courant();
    if (ctx !== undefined) Object.assign(ctx.payload, payload);
  }

  /** Impose la ressource quand l'écriture capturée ne suffit pas. */
  designer(ressourceId: string | number, libelle?: string): void {
    const ctx = this.courant();
    if (ctx === undefined) return;
    ctx.ressourceId = String(ressourceId);
    if (libelle !== undefined) ctx.libelle = libelle;
  }

  /** Renonce à notifier (action sans effet, par exemple). */
  annuler(): void {
    const ctx = this.courant();
    if (ctx !== undefined) ctx.annulee = true;
  }
}
