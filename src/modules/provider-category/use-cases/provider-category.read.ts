import { Injectable } from '@nestjs/common';
import { ProviderCategoryRepository } from '../repositories/provider-category.repository.js';
import type { ReadProviderCategory } from '../types/provider-category.types.js';

/** Lecture des catégories de prestataire. */
@Injectable()
export class ReadProviderCategoryUseCase {
  constructor(
    private readonly providerCategoryRepository: ProviderCategoryRepository,
  ) {}

  /** Liste les catégories triées par nom. */
  async findAll(): Promise<ReadProviderCategory[]> {
    return this.providerCategoryRepository.findAll();
  }

  /**
   * Renvoie une catégorie.
   *
   * @throws RecordNotFoundError si la catégorie n'existe pas.
   */
  async findById(id: number): Promise<ReadProviderCategory> {
    return this.providerCategoryRepository.findById(id);
  }
}
