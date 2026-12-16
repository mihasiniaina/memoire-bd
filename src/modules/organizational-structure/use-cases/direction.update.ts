import { Injectable } from '@nestjs/common';
import { DirectionRepository } from '../repositories/direction.repository.js';
import type { UpdateDirection } from '../types/direction.types.js';
import type { UpdateDirectionUseCaseInput } from '../types/use-case.structure-orga.types.js';
import { NotificationService, champsFournis } from '../../notification/notification.service.js';

@Injectable()
export class UpdateDirectionUseCase {
  constructor(
    private readonly directionRepository: DirectionRepository,
    private readonly notifications: NotificationService,
  ) {}

  private toUpdateDirection(
    input: UpdateDirectionUseCaseInput,
  ): UpdateDirection {
    return { nom: input.nomDirection };
  }

  async execute(input: UpdateDirectionUseCaseInput): Promise<void> {
    const modification = this.toUpdateDirection(input);
    await this.notifications.executerEtNotifier(
      (tx) => this.directionRepository.update(input.codeDirection, modification, tx),
      () => ({
        type: 'STRUCTURE_MODIFIE',
        ressourceId: input.codeDirection,
        libelle: `Direction ${input.nomDirection}`,
        payload: { niveau: 'direction', champsModifies: champsFournis(modification) },
      }),
    );
  }
}
