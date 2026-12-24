import { ApiProperty } from '@nestjs/swagger';
import { BeneficiaryResponseDto } from '../../beneficiary/dtos/beneficiary-response.dto.js';
import type { LibellesAttestation, ReadAttestation } from '../types/attestation.types.js';
import { StatutAttestation } from '../types/attestation.types.js';
import { StatutPEC } from '../../agent/types/agent.types.js';

class AgentLibelleDto {
  @ApiProperty()
  nom!: string;

  @ApiProperty()
  prenom!: string;

  @ApiProperty({ enum: StatutPEC })
  statutPEC!: StatutPEC;

  @ApiProperty({ type: String, nullable: true })
  observationMatricule!: string | null;
}

/** Libellés d'affichage d'une PEC dans les listes (P4). */
export class LibellesAttestationDto implements LibellesAttestation {
  @ApiProperty({ type: String, nullable: true })
  prestataire!: string | null;

  @ApiProperty({ type: String, nullable: true })
  lieu!: string | null;

  @ApiProperty({ type: () => AgentLibelleDto, nullable: true })
  agent!: AgentLibelleDto | null;

  @ApiProperty({ type: String, nullable: true, description: '« Retraité », nom de la direction, « Agence », ou null.' })
  affectation!: string | null;
}

/**
 * PEC renvoyée au client. Le chemin de stockage du PDF (`attestationPath`) reste
 * interne (D10) : le PDF se télécharge par `GET /attestations/{id}/pdf`.
 */
export class AttestationResponseDto implements Omit<ReadAttestation, 'attestationPath'> {
  @ApiProperty()
  id!: number;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  dateValidation!: Date | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true, description: 'Dernier jour de validité.' })
  dateExpiration!: Date | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true, description: 'Jour d’utilisation simulé ; null si non utilisée.' })
  dateUtilisation!: Date | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  dateRefus!: Date | null;

  @ApiProperty({ type: String, nullable: true })
  motifRefus!: string | null;

  @ApiProperty({ type: String, nullable: true })
  explicationRefus!: string | null;

  @ApiProperty({ description: 'Nom de la prestation au jour de la demande.' })
  naturePrestation!: string;

  @ApiProperty({ type: Number, nullable: true, description: 'null : demande en texte libre, antérieure à la liste des prestations.' })
  prestationID!: number | null;

  @ApiProperty({ type: String, nullable: true })
  servicePrestataire!: string | null;

  @ApiProperty({ enum: StatutAttestation })
  statut!: StatutAttestation;

  @ApiProperty()
  prestataireID!: number;

  @ApiProperty()
  idpBeneficiaire!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  datePEC!: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiProperty({ description: 'Version de la fiche, à renvoyer dans If-Match pour la modifier.' })
  version!: string;

  @ApiProperty({ enum: StatutAttestation })
  attestationStatut!: StatutAttestation;

  @ApiProperty({ type: () => BeneficiaryResponseDto })
  beneficiary!: BeneficiaryResponseDto;

  @ApiProperty({ type: () => LibellesAttestationDto, required: false })
  libelles?: LibellesAttestationDto;
}

/** Retire de la PEC ce qui ne doit pas sortir de l'API (D10). */
export function versAttestationResponse({
  attestationPath: _interne,
  ...attestation
}: ReadAttestation): AttestationResponseDto {
  return attestation;
}
