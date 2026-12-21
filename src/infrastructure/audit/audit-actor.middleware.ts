import { Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Response } from 'express';
import type { RequeteAuthentifiee } from '../../modules/auth/auth.types.js';
import { AuditContextService } from './audit-context.service.js';

/**
 * Copie l'identifiant de l'utilisateur authentifié (renseigné par
 * `TokenAuthMiddleware`) dans le contexte CLS de la requête, où l'extension
 * Prisma d'audit le lit pour alimenter `createdBy` / `updatedBy`.
 */
@Injectable()
export class AuditActorMiddleware implements NestMiddleware {
  constructor(private readonly audit: AuditContextService) {}

  /** Enregistre l'acteur de la requête s'il est authentifié, puis passe au middleware suivant. */
  use(requete: RequeteAuthentifiee, _reponse: Response, suivant: NextFunction) {
    const utilisateurId = requete.auth?.utilisateur.id;
    if (utilisateurId !== undefined) {
      this.audit.setActorId(utilisateurId);
    }
    suivant();
  }
}
