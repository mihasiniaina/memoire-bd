import { Injectable } from '@nestjs/common';
import { ProviderRepository } from '../repositories/provider.repository.js';
import type { CreateProvider, ReadProvider } from '../types/provider.types.js';
import { NotificationService } from '../../notification/notification.service.js';

@Injectable()
export class SaveProviderUseCase {
  constructor(
    private readonly providerRepository: ProviderRepository,
    private readonly notifications: NotificationService,
  ) {}

  async execute(
    input: Omit<CreateProvider, 'conventionPath'>,
    conventionPath: string,
  ): Promise<ReadProvider> {
    return this.notifications.executerEtNotifier(
      (tx) => this.providerRepository.create({ ...input, conventionPath }, tx),
      (r) => ({ type: 'PRESTATAIRE_CREE', ressourceId: String(r.id), libelle: r.nom }),
    );
  }
}
