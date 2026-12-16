import { Injectable } from '@nestjs/common';
import { ServiceRepository } from '../repositories/service.repository.js';
import type { CreateService } from '../types/service.types.js';
import type { CreateServiceUseCaseInput } from '../types/use-case.structure-orga.types.js';
import { NotificationService } from '../../notification/notification.service.js';

@Injectable()
export class CreateServiceUseCase {
  constructor(
    private readonly serviceRepository: ServiceRepository,
    private readonly notifications: NotificationService,
  ) {}

  private toCreateService(input: CreateServiceUseCaseInput): CreateService {
    return {
      codeService: input.codeService,
      nom: input.nomService,
      codeDirection: input.codeDirection,
    };
  }

  async execute(input: CreateServiceUseCaseInput): Promise<void> {
    await this.notifications.executerEtNotifier(
      (tx) => this.serviceRepository.create(this.toCreateService(input), tx),
      () => ({
        type: 'STRUCTURE_CREE',
        ressourceId: input.codeService,
        libelle: `Service ${input.nomService}`,
        payload: { niveau: 'service' },
      }),
    );
  }
}
