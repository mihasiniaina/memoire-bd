import { Injectable } from '@nestjs/common';
import { RecordNotFoundError } from '../../../common/errors/database.errors.js';
import { AgenceRepository } from '../repositories/agence.repository.js';
import type { ReadAgence } from '../types/agence.types.js';

/** Lecture des agences. */
@Injectable()
export class ReadAllAgencesUseCase {
  constructor(private readonly agenceRepository: AgenceRepository) {}

  /** Liste les agences. */
  async findAll(): Promise<ReadAgence[]> {
    return this.agenceRepository.findAll();
  }

  /**
   * Renvoie une agence.
   *
   * @throws RecordNotFoundError si l'agence n'existe pas.
   */
  async findById(codeAgence: string): Promise<ReadAgence> {
    const agence = await this.agenceRepository.findById(codeAgence);
    if (!agence) throw new RecordNotFoundError('Agence');
    return agence;
  }
}
