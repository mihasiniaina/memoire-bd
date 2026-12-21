import { applyDecorators, SetMetadata } from '@nestjs/common';
import { ApiOperation } from '@nestjs/swagger';

/** Clé de métadonnée lue par `ActionMetierInterceptor`. */
export const ACTION_METIER_METADATA = 'journal:actionMetier';

/**
 * Libellé métier d'une route de mutation, enregistré dans le journal des
 * actions (`journal_actions.action_metier`) pour toutes les écritures qu'elle
 * provoque. Sert aussi de résumé Swagger.
 *
 * @example @ActionMetier('Création d’un agent')
 */
export const ActionMetier = (libelle: string) =>
  applyDecorators(
    SetMetadata(ACTION_METIER_METADATA, libelle),
    ApiOperation({ summary: libelle }),
  );
