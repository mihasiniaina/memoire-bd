import { Injectable } from '@nestjs/common';
import { LocationRepository } from '../repositories/location.repository.js';
import type { ReadLieu } from '../types/location.types.js';

/** Lecture des lieux. */
@Injectable()
export class ReadLieuUseCase {
  constructor(private readonly lieuRepository: LocationRepository) {}

  /** Liste les lieux triés par nom. */
  async findAll(): Promise<ReadLieu[]> {
    return this.lieuRepository.findAll();
  }

  /**
   * Renvoie un lieu.
   *
   * @throws RecordNotFoundError si le lieu n'existe pas.
   */
  async findById(id: number): Promise<ReadLieu> {
    return this.lieuRepository.findById(id);
  }
}
