import { SetMetadata } from '@nestjs/common';
import type { TypeNotification } from './notification.registry.js';

export const NOTIFIER_METADATA = 'notification:type';
export const SANS_NOTIFICATION_METADATA = 'notification:aucune';

/**
 * Déclare le type de notification que produit le cas d'usage de la route.
 * Purement déclaratif : c'est le cas d'usage qui appelle
 * `NotificationService.enregistrer(evenement, tx)` dans sa transaction. La
 * déclaration sert au test de couverture des routes et à la documentation.
 */
export const Notifier = (type: TypeNotification) =>
  SetMetadata(NOTIFIER_METADATA, type);

/**
 * Exclut explicitement une route de mutation des notifications (connexion,
 * marquage comme lu…). Toute route POST/PUT/PATCH/DELETE doit porter
 * `@Notifier` ou `@SansNotification` : un test le vérifie.
 */
export const SansNotification = () =>
  SetMetadata(SANS_NOTIFICATION_METADATA, true);
