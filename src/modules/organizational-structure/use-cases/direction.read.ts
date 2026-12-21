import { Injectable } from '@nestjs/common';
import { DirectionRepository } from '../repositories/direction.repository.js';
import type { ReadDirectionWithServices } from '../types/direction.types.js';

/** Lecture des directions. */
@Injectable()
export class ReadAllDirectionsUseCase {
  constructor(private readonly directionRepository: DirectionRepository) {}

  /** Liste les directions avec leurs services, triés par nom. */
  async findAll(): Promise<ReadDirectionWithServices[]> {
    return this.directionRepository.findAllWithServices();
  }

  /**
   * Renvoie une direction avec ses services.
   *
   * @throws RecordNotFoundError si la direction n'existe pas.
   */
  async findById(codeDirection: string): Promise<ReadDirectionWithServices> {
    return this.directionRepository.findByIdWithServices(codeDirection);
  }
}
