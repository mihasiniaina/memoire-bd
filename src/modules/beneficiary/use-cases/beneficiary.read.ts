import { Injectable } from '@nestjs/common';
import { BeneficiaryRepository } from '../repositories/beneficiary.repository.js';
import type { ReadBeneficiary } from '../types/beneficiary.types.js';

/** Lecture des bénéficiaires. */
@Injectable()
export class ReadBeneficiaryUseCase {
  constructor(private readonly beneficiaryRepository: BeneficiaryRepository) {}

  /** Liste tous les bénéficiaires, triés par nom puis prénom. */
  async listAll(): Promise<ReadBeneficiary[]> {
    return this.beneficiaryRepository.findAll();
  }

  /** Liste les bénéficiaires rattachés à l'agent : lui-même, son conjoint et ses enfants. */
  async findByMatricule(matricule: number): Promise<ReadBeneficiary[]> {
    return this.beneficiaryRepository.findByMatricule(matricule);
  }

  /**
   * Renvoie un bénéficiaire par son IDP.
   *
   * @throws RecordNotFoundError si l'IDP n'existe pas.
   */
  async findByIdp(idp: string): Promise<ReadBeneficiary> {
    return this.beneficiaryRepository.findByIdp(idp);
  }
}
