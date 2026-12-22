import { Injectable, NotFoundException } from '@nestjs/common';
import { basename } from 'node:path';
import { ProviderRepository } from '../repositories/provider.repository.js';
import type { FilterProvider, ReadProvider } from '../types/provider.types.js';
import { FileStorageService } from '../../../infrastructure/storage/file-storage.service.js';

/** Lecture des prestataires et de leur convention. */
@Injectable()
export class ReadProviderUseCase {
  constructor(
    private readonly providerRepository: ProviderRepository,
    private readonly fileStorage: FileStorageService,
  ) {}

  /** Liste les prestataires triés par nom. */
  async findAll(): Promise<ReadProvider[]> {
    return this.providerRepository.findAll();
  }

  /** Filtre les prestataires par lieu et par catégorie. */
  async findByFilter(filter: FilterProvider): Promise<ReadProvider[]> {
    return this.providerRepository.findByFilter(filter);
  }

  /**
   * Lit la convention PDF du prestataire.
   *
   * @returns Le contenu du PDF et le nom du fichier.
   * @throws RecordNotFoundError si le prestataire n'existe pas.
   * @throws NotFoundException si aucune convention n'est enregistrée ou si le fichier est absent.
   */
  async findConvention(
    idProvider: number,
  ): Promise<{ buffer: Buffer; fileName: string }> {
    const path = await this.providerRepository.findConventionPath(idProvider);
    if (!path)
      throw new NotFoundException('Ce prestataire n’a pas de convention PDF.');
    const buffer = await this.fileStorage.readPdf(path);
    if (!buffer) throw new NotFoundException('Le PDF de la convention est introuvable.');
    return { buffer, fileName: basename(path) };
  }
}
