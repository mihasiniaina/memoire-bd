import { Injectable } from '@nestjs/common';
import { DirectionRepository } from '../repositories/direction.repository.js';
import type { UpdateDirection } from '../types/direction.types.js';
import type { UpdateDirectionUseCaseInput } from '../types/use-case.structure-orga.types.js';
import { NotificationService, champsFournis } from '../../notification/notification.service.js';
import { verifierVersion } from '../../../common/concurrence/version.js';

/** Modification d'une direction. */
@Injectable()
export class UpdateDirectionUseCase {
  constructor(
    private readonly directionRepository: DirectionRepository,
    private readonly notifications: NotificationService,
  ) {}

  /** Extrait les champs modifiables de la direction. */
  private toUpdateDirection(
    input: UpdateDirectionUseCaseInput,
  ): UpdateDirection {
    return { nom: input.nomDirection };
  }

  /**
   * Renomme la direction et enregistre la notification `STRUCTURE_MODIFIE`.
   *
   * @throws RecordNotFoundError si la direction n'existe pas.
   */
  async execute(input: UpdateDirectionUseCaseInput, version?: Date): Promise<void> {
    const modification = this.toUpdateDirection(input);
    await this.notifications.executerEtNotifier(
      async (tx) => {
        await verifierVersion(tx, '"personnel"."directions"', 'code_direction', input.codeDirection, version);
        return this.directionRepository.update(input.codeDirection, modification, tx);
      },
      () => ({
        type: 'STRUCTURE_MODIFIE',
        ressourceId: input.codeDirection,
        libelle: `Direction ${input.nomDirection}`,
        payload: { niveau: 'direction', champsModifies: champsFournis(modification) },
      }),
    );
  }
}
