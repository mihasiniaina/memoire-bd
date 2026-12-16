/** Échange RabbitMQ (fanout) des notifications temps réel. */
export const ECHANGE_NOTIFICATIONS = 'notifications';

/**
 * Port de publication vers le broker. L'implémentation RabbitMQ est
 * remplacée par un double en mémoire dans les tests.
 */
export abstract class EventPublisher {
  /**
   * Publie un message persistant et attend l'accusé du broker : une promesse
   * résolue signifie que le broker a pris le message en charge.
   */
  abstract publier(
    echange: string,
    message: unknown,
    options: { messageId: string; type: string },
  ): Promise<void>;
}
