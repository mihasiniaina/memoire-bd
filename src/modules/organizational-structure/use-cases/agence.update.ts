import { Injectable } from '@nestjs/common';
import { AgenceRepository } from '../repositories/agence.repository.js';
import type { UpdateAgence } from '../types/agence.types.js';
import type { UpdateAgenceUseCaseInput } from '../types/use-case.structure-orga.types.js';
import { NotificationService, champsFournis } from '../../notification/notification.service.js';

@Injectable()
export class UpdateAgenceUseCase {
  constructor(
    private readonly agenceRepository: AgenceRepository,
    private readonly notifications: NotificationService,
  ) {}

  private toUpdateAgence(input: UpdateAgenceUseCaseInput): UpdateAgence {
    return { nomAgence: input.nomAgence };
  }

  async execute(input: UpdateAgenceUseCaseInput): Promise<void> {
    const modification = this.toUpdateAgence(input);
    await this.notifications.executerEtNotifier(
      (tx) => this.agenceRepository.update(input.codeAgence, modification, tx),
      () => ({
        type: 'STRUCTURE_MODIFIE',
        ressourceId: input.codeAgence,
        libelle: `Agence ${input.nomAgence}`,
        payload: { niveau: 'agence', champsModifies: champsFournis(modification) },
      }),
    );
  }
}
