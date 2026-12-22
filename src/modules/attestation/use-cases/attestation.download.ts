import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { StatutAttestation } from '../types/attestation.types.js';
import { FileStorageService } from '../../../infrastructure/storage/file-storage.service.js';
import { AttestationRepository } from '../repositories/attestation.repository.js';

/**
 * Renvoie le PDF d'une attestation, à télécharger ou imprimer. Seule une
 * attestation validée sort de l'application : une attestation en attente ou
 * refusée n'est pas une prise en charge valable.
 */
@Injectable()
export class DownloadAttestationUseCase {
  constructor(
    private readonly attestationRepository: AttestationRepository,
    private readonly fileStorage: FileStorageService,
  ) {}

  /**
   * Lit le PDF d'une attestation validée et calcule sa référence (`AAAA-NNN`).
   *
   * @param id - Identifiant de l'attestation.
   * @throws RecordNotFoundError si l'attestation n'existe pas.
   * @throws ConflictException si l'attestation n'est pas validée.
   * @throws NotFoundException si le PDF est absent.
   */
  async execute(id: number): Promise<{ pdf: Buffer; reference: string }> {
    const attestation = await this.attestationRepository.findById(id);

    if (attestation.statut !== StatutAttestation.VALIDEE) {
      throw new ConflictException(
        'Seule une prise en charge validée peut être téléchargée ou imprimée.',
      );
    }
    if (!attestation.attestationPath) {
      throw new NotFoundException('La prise en charge est introuvable.');
    }

    const pdf = await this.fileStorage.readPdf(attestation.attestationPath);
    if (!pdf) throw new NotFoundException('Le PDF de la prise en charge est introuvable.');

    const year = attestation.datePEC.getFullYear();
    return { pdf, reference: `${year}-${String(id).padStart(3, '0')}` };
  }
}
