import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { StatutAttestation } from '../types/attestation.types.js';
import { FileStorageService } from '../../../infrastructure/storage/file-storage.service.js';
import { AttestationRepository } from '../repositories/attestation.repository.js';

/**
 * Returns the PDF of an attestation, for download or printing. Only a
 * validated attestation leaves the application: a pending or refused one
 * is not a valid care authorisation.
 */
@Injectable()
export class DownloadAttestationUseCase {
  constructor(
    private readonly attestationRepository: AttestationRepository,
    private readonly fileStorage: FileStorageService,
  ) {}

  async execute(id: number): Promise<{ pdf: Buffer; reference: string }> {
    const attestation = await this.attestationRepository.findById(id);

    if (attestation.statut !== StatutAttestation.VALIDEE) {
      throw new ConflictException(
        'Only a validated attestation can be downloaded or printed.',
      );
    }
    if (!attestation.attestationPath) {
      throw new NotFoundException('Attestation not found');
    }

    const pdf = await this.fileStorage.readPdf(attestation.attestationPath);
    if (!pdf) throw new NotFoundException('PDF file not found');

    const year = attestation.datePEC.getFullYear();
    return { pdf, reference: `${year}-${String(id).padStart(3, '0')}` };
  }
}
