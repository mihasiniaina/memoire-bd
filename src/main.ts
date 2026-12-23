import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module.js';
import { ApplicationExceptionFilter } from './common/filters/application-exception.filter.js';
import { SoftDeleteExceptionFilter } from './common/filters/soft-delete-exception.filter.js';
import { ValidationPipe } from '@nestjs/common';
import { env } from './common/settings/env.validator.js';
import { journaliserRequetesLentes } from './common/middlewares/requetes-lentes.middleware.js';

/** Démarre l'API : filtres d'exceptions et validation globaux, puis écoute HTTP. */
async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.enableShutdownHooks();
  app.use(journaliserRequetesLentes(env.REQUETE_LENTE_MS));
  // Nest essaie les filtres globaux du dernier au premier : le filtre fourre-tout
  // (@Catch()) doit donc venir en premier, sinon il intercepte aussi les
  // SoftDeleteError (demandes de suppression) et les transforme en 500.
  app.useGlobalFilters(
    new ApplicationExceptionFilter(),
    new SoftDeleteExceptionFilter(),
  );
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
    }),
  );
  if (env.SWAGGER_ACTIF) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('CEM Medical Expenses API')
      .setDescription('API documentation for CEM medical expense management.')
      .setVersion('1.0')
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('docs', app, document);
  }
  app.enableCors({
    origin: env.FRONTEND_BASE_URL,
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'X-CSRF-Token', 'If-Match'],
    // F4 : le nom de fichier proposé par l'API reste lisible depuis le front.
    exposedHeaders: ['Content-Disposition'],
  });
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
