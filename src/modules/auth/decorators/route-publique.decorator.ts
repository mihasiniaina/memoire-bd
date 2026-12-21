import { SetMetadata } from '@nestjs/common';

/** Clé de métadonnée lue par `SessionAuthGuard`. */
export const ROUTE_PUBLIQUE = 'auth:routePublique';

/**
 * Seule exception au verrou par défaut : toutes les routes exigent une
 * session, sauf celles marquées ainsi (démarrage du flux OIDC).
 */
export const RoutePublique = () => SetMetadata(ROUTE_PUBLIQUE, true);
