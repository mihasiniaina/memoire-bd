import { Injectable } from '@nestjs/common';
import { ClsService } from 'nestjs-cls';
import { AUDIT_ACTOR_KEY } from './audit.constants.js';

export interface AuditCreation {
  createdBy: number;
  updatedBy: number;
}

export interface AuditModification {
  updatedBy: number;
}

/** Accès typé à l'acteur courant stocké dans le contexte CLS de la requête. */
@Injectable()
export class AuditContextService {
  constructor(private readonly cls: ClsService) {}

  setActorId(actorId: number): void {
    this.cls.set(AUDIT_ACTOR_KEY, actorId);
  }

  /** Acteur de la requête, ou `undefined` hors requête ou pour un anonyme. */
  getActorId(): number | undefined {
    if (!this.cls.isActive()) return undefined;
    return this.cls.get<number | undefined>(AUDIT_ACTOR_KEY);
  }

  /**
   * Champs d'audit d'une création, pour les écritures imbriquées que
   * l'extension Prisma ne voit pas. Vide sans acteur : le défaut SQL s'applique.
   */
  creation(): Partial<AuditCreation> {
    const actorId = this.getActorId();
    return actorId === undefined
      ? {}
      : { createdBy: actorId, updatedBy: actorId };
  }

  /** Champs d'audit d'une modification imbriquée. */
  modification(): Partial<AuditModification> {
    const actorId = this.getActorId();
    return actorId === undefined ? {} : { updatedBy: actorId };
  }
}
