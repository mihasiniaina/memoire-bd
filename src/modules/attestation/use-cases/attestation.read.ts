import { Injectable } from '@nestjs/common';
import { AttestationRepository } from '../repositories/attestation.repository.js';
import { MotifRefusRepository } from '../repositories/motif-refus.repository.js';

/** Lecture des attestations. */
@Injectable()
export class ReadAttestationUseCase {
  constructor(
    private readonly attestationRepository: AttestationRepository,
    private readonly motifs: MotifRefusRepository,
  ) {}

  /** Liste les motifs de refus déjà saisis, les plus utilisés d'abord. */
  listerMotifsRefus() {
    return this.motifs.lister();
  }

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
