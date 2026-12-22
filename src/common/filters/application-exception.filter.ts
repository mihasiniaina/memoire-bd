import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  CheckConstraintError,
  ConstraintError,
  DatabaseConnectionError,
  DatabaseError,
  DatabaseSchemaError,
  FieldError,
  ForeignKeyError,
  RecordError,
  TransactionError,
  UnknownDatabaseError,
} from '../errors/database.errors.js';
import { UnsupportedImageTypeException } from '../errors/unsupported-image-type.exception.js';
import { traduireCorps } from '../errors/messages-fr.js';
import { env } from '../settings/env.validator.js';

/** Filtre global : convertit toute exception en réponse HTTP sans fuite de détails internes. */
@Catch()
export class ApplicationExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApplicationExceptionFilter.name);

  /**
 * Journalise les détails côté serveur (en développement) et renvoie au client
 * une réponse HTTP nettoyée.
 *
 * @param exception - Exception levée.
 * @param host - Contexte d'exécution Nest.
 */
  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    const status = this.getStatus(exception);

    if (env.NODE_ENV === 'development') {
      this.logger.error(
        `${this.getExceptionName(exception)} (${status}): ${this.getExceptionMessage(exception)}`,
        exception instanceof Error ? exception.stack : undefined,
      );
    }

    if (exception instanceof HttpException) {
      // Messages par défaut de class-validator, des pipes et de Multer : en français (D18).
      response.status(status).json(traduireCorps(exception.getResponse()));
      return;
    }

    response.status(status).json({
      statusCode: status,
      error: this.getErrorName(status),
      message:
        exception instanceof DatabaseError
          ? this.getClientMessage(exception)
          : 'Une erreur interne est survenue.',
    });
  }

  /** Associe un code HTTP aux exceptions applicatives, de base de données et d'upload. */
  private getStatus(exception: unknown): number {
    if (exception instanceof HttpException) return exception.getStatus();
    if (
      !(exception instanceof DatabaseError) &&
      !(exception instanceof UnsupportedImageTypeException)
    ) {
      return HttpStatus.INTERNAL_SERVER_ERROR;
    }
    if (exception instanceof UnsupportedImageTypeException) {
      return HttpStatus.BAD_REQUEST;
    }
    if (exception instanceof RecordError) return HttpStatus.NOT_FOUND;
    if (exception instanceof FieldError) return HttpStatus.BAD_REQUEST;
    // Une règle de cohérence enfreinte (dates de convention, affectation…) est une
    // saisie invalide, pas un conflit (PR2).
    if (exception instanceof CheckConstraintError) return HttpStatus.BAD_REQUEST;
    // Référence vers un élément absent (agence, agent…) : 422, pas 409 (A5).
    if (exception instanceof ForeignKeyError && exception.cas === 'reference') {
      return HttpStatus.UNPROCESSABLE_ENTITY;
    }
    if (
      exception instanceof ConstraintError ||
      exception instanceof TransactionError
    ) {
      return HttpStatus.CONFLICT;
    }
    if (exception instanceof DatabaseConnectionError)
      return HttpStatus.SERVICE_UNAVAILABLE;
    if (
      exception instanceof DatabaseSchemaError ||
      exception instanceof UnknownDatabaseError
    ) {
      return HttpStatus.INTERNAL_SERVER_ERROR;
    }
    return HttpStatus.INTERNAL_SERVER_ERROR;
  }

  /** Masque les détails internes de la base tout en gardant les messages métier sûrs. */
  private getClientMessage(exception: DatabaseError): string {
    if (
      exception instanceof UnknownDatabaseError ||
      exception instanceof DatabaseSchemaError
    ) {
      return 'Une erreur interne est survenue.';
    }
    return exception.message;
  }

  /** Nom de l'exception, pour les logs. */
  private getExceptionName(exception: unknown): string {
    return exception instanceof Error ? exception.name : 'UnknownException';
  }

  /** Message de l'exception, pour les logs. */
  private getExceptionMessage(exception: unknown): string {
    return exception instanceof Error ? exception.message : String(exception);
  }

  /** Libellé HTTP standard du code de statut. */
  private getErrorName(status: number): string {
    switch (status) {
      case HttpStatus.BAD_REQUEST:
        return 'Bad Request';
      case HttpStatus.NOT_FOUND:
        return 'Not Found';
      case HttpStatus.CONFLICT:
        return 'Conflict';
      case HttpStatus.UNPROCESSABLE_ENTITY:
        return 'Unprocessable Entity';
      case HttpStatus.SERVICE_UNAVAILABLE:
        return 'Service Unavailable';
      default:
        return 'Internal Server Error';
    }
  }
}
