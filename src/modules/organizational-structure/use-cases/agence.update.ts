import { Injectable } from '@nestjs/common';
import { AgenceRepository } from '../repositories/agence.repository.js';
import type { UpdateAgence } from '../types/agence.types.js';
import type { UpdateAgenceUseCaseInput } from '../types/use-case.structure-orga.types.js';
import { NotificationService, champsFournis } from '../../notification/notification.service.js';

/** Modification d'une agence. */
@Injectable()
export class UpdateAgenceUseCase {
  constructor(
    private readonly agenceRepository: AgenceRepository,
    private readonly notifications: NotificationService,
  ) {}

  /** Extrait les champs modifiables de l'agence. */
  private toUpdateAgence(input: UpdateAgenceUseCaseInput): UpdateAgence {
    return { nomAgence: input.nomAgence };
  }

  /**
   * Renomme l'agence et enregistre la notification `STRUCTURE_MODIFIE`.
   *
   * @throws RecordNotFoundError si l'agence n'existe pas.
   */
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
