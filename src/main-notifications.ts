import { NestFactory } from '@nestjs/core';
import { env } from './common/settings/env.validator.js';
import { NotificationsAppModule } from './notifications.module.js';

/**
 * Point d'entrée du service temps réel déployé seul :
 * `node dist/main-notifications`. Mettre alors
 * `NOTIFICATION_TEMPS_REEL_INTEGRE=false` côté API.
 */
async function bootstrap() {
  const app = await NestFactory.create(NotificationsAppModule);
  app.enableShutdownHooks();
  app.enableCors({
    origin: env.FRONTEND_BASE_URL,
    credentials: true,
    methods: ['GET', 'OPTIONS'],
  });
  await app.listen(env.NOTIFICATION_PORT);
}
await bootstrap();
