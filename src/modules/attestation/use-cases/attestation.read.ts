import { Injectable } from '@nestjs/common';
import { AttestationRepository } from '../repositories/attestation.repository.js';

/** Lecture des attestations. */
@Injectable()
export class ReadAttestationUseCase {
  constructor(private readonly attestationRepository: AttestationRepository) {}

   /** Liste les attestations, les plus récentes d'abord. */
   findAll(){
    return this.attestationRepository.findAll();
  }

   /** Renvoie une attestation. */
   findById(id: number) {
    return this.attestationRepository.findById(id);
  }

   /** Liste les attestations du bénéficiaire. */
   findByBeneficiaryIdp(beneficiaryIdp: string) {
    return this.attestationRepository.findByBeneficiaryIdp(
      beneficiaryIdp,
    );
  }
}
