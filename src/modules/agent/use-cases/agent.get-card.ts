import { Injectable, NotFoundException } from '@nestjs/common';
import { extname, basename } from 'node:path';
import { AgentRepository } from '../repositories/agent.repository.js';
import { FileStorageService } from '../../../infrastructure/storage/file-storage.service.js';
import type { AgentCardFile } from '../types/use-case.agent.types.js';

const MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

/** Lecture de la carte professionnelle d'un agent sur le disque. */
@Injectable()
export class GetAgentCardUseCase {
  constructor(
    private readonly agentRepository: AgentRepository,
    private readonly fileStorage: FileStorageService,
  ) {}

  /**
   * Ouvre la carte professionnelle de l'agent et en déduit le type MIME.
   *
   * @param matricule - Matricule de l'agent.
   * @returns Le flux, le type MIME et le nom du fichier.
   * @throws NotFoundException si le fichier est absent du disque.
   */
  async execute(matricule: number): Promise<AgentCardFile> {
    const carteProfessionnellePath =
      await this.agentRepository.findAgentCard(matricule);

    const stream = await this.fileStorage.openImage(carteProfessionnellePath);
    if (!stream) {
      throw new NotFoundException('La carte professionnelle est introuvable.');
    }

    return {
      stream,
      mimeType:
        MIME_BY_EXT[extname(carteProfessionnellePath).toLowerCase()] ??
        'application/octet-stream',
      fileName: basename(carteProfessionnellePath),
    };
  }
}
