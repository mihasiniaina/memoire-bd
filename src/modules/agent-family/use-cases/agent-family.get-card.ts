import { Injectable, NotFoundException } from '@nestjs/common';
import { basename, extname } from 'node:path';
import { FamilleAgentRepository } from '../repositories/agent-family.repository.js';
import { FileStorageService } from '../../../infrastructure/storage/file-storage.service.js';
import type { AgentCardFile } from '../types/agent-family.types.js';

const MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

/** Lecture de la carte sociale d'un membre de la famille sur le disque. */
@Injectable()
export class GetFamilleCardUseCase {
  constructor(
    private readonly familleAgentRepository: FamilleAgentRepository,
    private readonly fileStorage: FileStorageService,
  ) {}

  /**
   * Ouvre la carte sociale et en déduit le type MIME.
   *
   * @param id - Identifiant du membre de la famille.
   * @returns Le flux, le type MIME et le nom du fichier.
   * @throws RecordNotFoundError si le membre n'existe pas.
   * @throws NotFoundException si le fichier est absent du disque.
   */
  async execute(id: number): Promise<AgentCardFile> {
    const cardPath = await this.familleAgentRepository.findCardById(id);

    const stream = await this.fileStorage.openImage(cardPath);
    if (!stream) {
      throw new NotFoundException('La carte sociale est introuvable.');
    }

    return {
      stream,
      mimeType:
        MIME_BY_EXT[extname(cardPath).toLowerCase()] ??
        'application/octet-stream',
      fileName: basename(cardPath),
    };
  }
}
