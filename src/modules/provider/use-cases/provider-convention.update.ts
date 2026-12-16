import { Injectable } from '@nestjs/common';
import { FileStorageService } from '../../../infrastructure/storage/file-storage.service.js';
import { ProviderRepository } from '../repositories/provider.repository.js';
import type { ReadProvider } from '../types/provider.types.js';
import { NotificationService } from '../../notification/notification.service.js';

@Injectable()
export class UpdateProviderConventionUseCase {
  constructor(
    private readonly providerRepository: ProviderRepository,
    private readonly fileStorage: FileStorageService,
    private readonly notifications: NotificationService,
  ) {}

  async execute(idProvider: number, newPath: string): Promise<ReadProvider> {
    const oldPath =
      await this.providerRepository.findConventionPath(idProvider);
    const updated = await this.notifications.executerEtNotifier(
      (tx) => this.providerRepository.updateConventionPath(idProvider, newPath, tx),
      (r) => ({
        type: 'PRESTATAIRE_MODIFIE',
        ressourceId: String(r.id),
        libelle: r.nom,
        payload: { champsModifies: ['convention'] },
      }),
    );
    if (oldPath) await this.fileStorage.deletePdf(oldPath);
    return updated;
  }
}
