import { Injectable } from '@nestjs/common';
import { AttestationRepository } from '../repositories/attestation.repository.js';
import {
  StatutAttestation,
  type ReadAttestation,
} from '../types/attestation.types.js';

@Injectable()
export class ReviewAttestationUseCase {
  constructor(
    private readonly attestationRepository: AttestationRepository,
  ) {}

  async approve(attestationId: number): Promise<ReadAttestation> {
    return this.attestationRepository.updateStatus(
      attestationId,
      StatutAttestation.VALIDEE,
    );
  }

  async reject(attestationId: number): Promise<ReadAttestation> {
    return this.attestationRepository.updateStatus(
      attestationId,
      StatutAttestation.REFUSEE,
    );
  }
}
