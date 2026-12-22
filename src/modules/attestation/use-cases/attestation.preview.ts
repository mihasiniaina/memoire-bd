import { Injectable, NotFoundException } from '@nestjs/common';
import { FileStorageService } from '../../../infrastructure/storage/file-storage.service.js';
import { AttestationRepository } from '../repositories/attestation.repository.js';
import { AttestationPdfService } from '../services/attesatation-pdf.service.js';

/** Aperçu d'une attestation. */
@Injectable()
export class PreviewAttestation {
  constructor(
    private readonly attestationRepository: AttestationRepository,
    private readonly fileStorage: FileStorageService,
    private readonly pdfService: AttestationPdfService,
  ) {}

  /**
   * Convertit la première page du PDF de l'attestation en image PNG.
   *
   * @param id - Identifiant de l'attestation.
   * @throws RecordNotFoundError si l'attestation n'existe pas.
   * @throws NotFoundException si le PDF est absent.
   */
  async execute(id: number): Promise<Buffer> {
    const attestation = await this.attestationRepository.findById(id);

    if (!attestation.attestationPath) {
      throw new NotFoundException('La prise en charge est introuvable.');
    }

    const pdf = await this.fileStorage.readPdf(attestation.attestationPath);
    if (!pdf) throw new NotFoundException('Le PDF de la prise en charge est introuvable.');

    return this.pdfService.renderFirstPageAsPng(pdf);
  }
}
