import { Injectable } from '@nestjs/common';
import { NotificationService } from '../../notification/notification.service.js';
import { PrestationRepository } from '../repositories/prestation.repository.js';
import type { CreatePrestation, ReadPrestation } from '../types/prestation.types.js';

/** Création d'une prestation. */
@Injectable()
export class SavePrestationUseCase {
  constructor(
    private readonly prestationRepository: PrestationRepository,
    private readonly notifications: NotificationService,
  ) {}

  /** Crée la prestation et enregistre la notification `PRESTATION_CREE`. */
  async execute(input: CreatePrestation): Promise<ReadPrestation> {
    return this.notifications.executerEtNotifier(
      (tx) => this.prestationRepository.create(input, tx),
      (r) => ({ type: 'PRESTATION_CREE', ressourceId: String(r.id), libelle: r.nom }),
    );
  }
}
