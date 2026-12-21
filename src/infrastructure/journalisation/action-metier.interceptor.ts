import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
/** Clé de métadonnées de `@ApiOperation` (non exportée par @nestjs/swagger). */
const API_OPERATION = 'swagger/apiOperation';
import type { Observable } from 'rxjs';
import { AuditContextService } from '../audit/audit-context.service.js';
import { ACTION_METIER_METADATA } from './action-metier.decorator.js';

/**
 * Place le libellé métier de la route dans le contexte CLS : `@ActionMetier`,
 * à défaut le résumé `@ApiOperation` déjà présent sur la route.
 */
@Injectable()
export class ActionMetierInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly audit: AuditContextService,
  ) {}

  /** Enregistre le libellé métier des requêtes HTTP avant d'exécuter la route. */
  intercept(contexte: ExecutionContext, suivant: CallHandler): Observable<unknown> {
    if (contexte.getType() === 'http') {
      const cibles = [contexte.getHandler(), contexte.getClass()];
      const libelle =
        this.reflector.getAllAndOverride<string>(ACTION_METIER_METADATA, cibles) ??
        this.reflector.get<{ summary?: string } | undefined>(
          API_OPERATION,
          contexte.getHandler(),
        )?.summary;
      if (libelle !== undefined) this.audit.setAction(libelle);
    }
    return suivant.handle();
  }
}
