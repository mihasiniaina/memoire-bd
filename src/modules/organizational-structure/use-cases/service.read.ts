import { Injectable } from '@nestjs/common';
import { RecordNotFoundError } from '../../../common/errors/database.errors.js';
import { ServiceRepository } from '../repositories/service.repository.js';
import type { ReadService } from '../types/service.types.js';
import type { ReadServicesByDirectionUseCaseInput } from '../types/use-case.structure-orga.types.js';

/** Lecture des services. */
@Injectable()
export class ReadServiceUseCase {
  constructor(private readonly serviceRepository: ServiceRepository) {}

  /** Liste les services par direction puis par nom. */
  async findAll(): Promise<ReadService[]> {
    return this.serviceRepository.findAll();
  }

  /**
   * Renvoie un service.
   *
   * @throws RecordNotFoundError si le service n'existe pas.
   */
  async findById(codeService: string): Promise<ReadService> {
    const service = await this.serviceRepository.findById(codeService);
    if (!service) throw new RecordNotFoundError('Service');
    return service;
  }

  /** Liste les services d'une direction, triés par nom. */
  async findByDirection(
    input: ReadServicesByDirectionUseCaseInput,
  ): Promise<ReadService[]> {
    return this.serviceRepository.findByCodeDirection(input.codeDirection);
  }
}
