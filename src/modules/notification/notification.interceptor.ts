import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { from, mergeMap, type Observable } from 'rxjs';
import { AuditContextService } from '../../infrastructure/audit/audit-context.service.js';
import { NotificationContextService } from './notification-context.service.js';
import { libelleDe } from './notification.extension.js';
import { definitionDe, type TypeNotification } from './notification.registry.js';
import { NotificationService } from './notification.service.js';
import { NOTIFIER_METADATA } from './notifier.decorator.js';

/**
 * Ouvre le contexte de notification des routes `@Notifier`, puis, si le
 * gestionnaire réussit, enregistre la notification. Un échec de notification
 * est journalisé sans faire échouer l'action déjà validée.
 */
@Injectable()
export class NotificationInterceptor implements NestInterceptor {
  private readonly logger = new Logger(NotificationInterceptor.name);

  constructor(
    private readonly reflector: Reflector,
    private readonly contexte: NotificationContextService,
    private readonly audit: AuditContextService,
    private readonly notifications: NotificationService,
  ) {}

  intercept(execution: ExecutionContext, suivant: CallHandler): Observable<unknown> {
    if (execution.getType() !== 'http') return suivant.handle();
    const type = this.reflector.get<TypeNotification | undefined>(
      NOTIFIER_METADATA,
      execution.getHandler(),
    );
    if (type === undefined) return suivant.handle();

    this.contexte.ouvrir(type);
    return suivant.handle().pipe(
      mergeMap((reponse) => from(this.enregistrer().then(() => reponse))),
    );
  }

  private async enregistrer(): Promise<void> {
    const ctx = this.contexte.courant();
    if (ctx === undefined || ctx.annulee) return;
    try {
      const def = definitionDe(ctx.type);
      // La dernière écriture du modèle de la ressource : après une création
      // suivie d'une mise à jour (fichier, statut), c'est l'état final.
      const ecriture = [...ctx.ecritures].reverse().find((e) => e.modele === def?.modele);
      await this.notifications.enregistrer({
        type: ctx.type,
        acteurId: this.audit.getActorId(),
        ressourceId: ctx.ressourceId ?? ecriture?.identifiant,
        libelle: ctx.libelle ?? libelleDe(ecriture),
        cibles: ctx.cibles,
        payload: ctx.payload,
      });
    } catch (erreur) {
      this.logger.error(
        `Notification ${ctx.type} non enregistrée`,
        erreur instanceof Error ? erreur.stack : String(erreur),
      );
    }
  }
}
