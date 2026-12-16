import { Injectable } from '@nestjs/common';
import { LocationRepository } from '../repositories/location.repository.js';
import type { CreateLieu, ReadLieu } from '../types/location.types.js';
import { NotificationService } from '../../notification/notification.service.js';

@Injectable()
export class SaveLieuUseCase {
  constructor(
    private readonly lieuRepository: LocationRepository,
    private readonly notifications: NotificationService,
  ) {}

  async execute(input: CreateLieu): Promise<ReadLieu> {
    return this.notifications.executerEtNotifier(
      (tx) => this.lieuRepository.create(input, tx),
      (r) => ({ type: 'LIEU_CREE', ressourceId: String(r.id), libelle: r.nom }),
    );
  }
}
