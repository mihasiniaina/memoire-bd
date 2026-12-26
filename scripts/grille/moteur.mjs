/**
 * Démarre le moteur de l'assistant sans l'API : mêmes outils, même consigne, même base.
 * Les tâches de fond (relais et purge des notifications) restent à l'API, qui peut tourner à côté.
 */
import 'reflect-metadata';
import { Global, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { PrismaModule } from '../../dist/infrastructure/prisma/prisma.module.js';
import { PrismaService } from '../../dist/infrastructure/prisma/prisma.service.js';
import { AssistantModule } from '../../dist/modules/assistant/assistant.module.js';
import { ModeleLangage } from '../../dist/modules/assistant/modele/modele.port.js';
import { ActionsService } from '../../dist/modules/assistant/services/actions.service.js';
import { ConversationService } from '../../dist/modules/assistant/services/conversation.service.js';
import { ElementsService } from '../../dist/modules/assistant/services/elements.service.js';
import { ExecuteurOutilsService, OUTILS } from '../../dist/modules/assistant/services/executeur-outils.service.js';
import { AuthModule } from '../../dist/modules/auth/auth.module.js';
import { NotificationLectureService } from '../../dist/modules/notification/notification-lecture.service.js';
import { NotificationRelaisService } from '../../dist/modules/notification/notification-relais.service.js';
import { NotificationService } from '../../dist/modules/notification/notification.service.js';

class NotificationsSansRelais {}
Global()(NotificationsSansRelais);
Module({
  imports: [PrismaModule, AuthModule],
  providers: [NotificationService, NotificationLectureService, { provide: NotificationRelaisService, useValue: { declencher() {} } }],
  exports: [NotificationService, NotificationLectureService],
})(NotificationsSansRelais);

class MoteurGrille {}
Module({ imports: [NotificationsSansRelais, AssistantModule] })(MoteurGrille);

export async function demarrerMoteur() {
  const application = await NestFactory.createApplicationContext(MoteurGrille, { logger: ['error'] });
  const actions = application.get(ActionsService, { strict: false });
  // La grille ne fait que proposer. Confirmer est coupé ici, au cas où un essai le demanderait.
  actions.confirmer = () => Promise.reject(new Error('La grille ne confirme jamais une action.'));
  return {
    application,
    prisma: application.get(PrismaService, { strict: false }),
    modele: application.get(ModeleLangage, { strict: false }),
    conversations: application.get(ConversationService, { strict: false }),
    elements: application.get(ElementsService, { strict: false }),
    executeur: application.get(ExecuteurOutilsService, { strict: false }),
    outils: application.get(OUTILS, { strict: false }),
  };
}
