import { Injectable } from '@nestjs/common';
import { PrestationRepository } from '../repositories/prestation.repository.js';
import type { ReadPrestation } from '../types/prestation.types.js';

/** Lecture des prestations. */
@Injectable()
export class ReadPrestationUseCase {
  constructor(private readonly prestationRepository: PrestationRepository) {}

  /** Liste les prestations triées par nom. */
  async findAll(): Promise<ReadPrestation[]> {
    return this.prestationRepository.findAll();
  }
}
