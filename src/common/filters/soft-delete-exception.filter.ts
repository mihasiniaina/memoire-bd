import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  DeletionNotPendingError,
  DeletionValidationRequiredError,
  EntityDeletedError,
  HardDeleteForbiddenError,
  SoftDeleteError,
} from '../errors/soft-delete.errors.js';

/** Convertit les erreurs de suppression logique en réponse HTTP avec un `code` stable. */
@Catch(SoftDeleteError)
export class SoftDeleteExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(SoftDeleteExceptionFilter.name);

  /**
 * Journalise la violation et renvoie la forme d'erreur stable de l'API
 * (`code`, `model`, `message`, `details` éventuels).
 *
 * @param exception - Erreur de suppression logique.
 * @param host - Contexte d'exécution Nest.
 */
  catch(exception: SoftDeleteError, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    const status = this.getStatus(exception);

    this.logger.error(
      `${exception.name} [${exception.code}] - ${exception.message}`,
      exception.stack,
    );

    response.status(status).json({
      statusCode: status,
      error: this.getErrorName(status),
      code: exception.code,
      model: exception.model,
      message: exception.message,
      ...('details' in exception && exception.details
        ? { details: exception.details }
        : {}),
    });
  }

  /** Associe un code HTTP selon la catégorie d'erreur (statut explicite prioritaire). */
  private getStatus(exception: SoftDeleteError): number {
    if ('status' in exception && typeof exception.status === 'number') {
      return exception.status;
    }
    switch (exception.constructor) {
      case EntityDeletedError:
        return HttpStatus.GONE;
      case HardDeleteForbiddenError:
      case DeletionValidationRequiredError:
        return HttpStatus.BAD_REQUEST;
      case DeletionNotPendingError:
        return HttpStatus.CONFLICT;
      default:
        return HttpStatus.CONFLICT;
    }
  }

  /** Libellé HTTP standard du code de statut. */
  private getErrorName(status: number): string {
    switch (status) {
      case HttpStatus.BAD_REQUEST:
        return 'Bad Request';
      case HttpStatus.CONFLICT:
        return 'Conflict';
      case HttpStatus.GONE:
        return 'Gone';
      case HttpStatus.NOT_FOUND:
        return 'Not Found';
      case HttpStatus.FORBIDDEN:
        return 'Forbidden';
      default:
        return 'Conflict';
    }
  }
}
