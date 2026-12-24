import { ApiProperty } from '@nestjs/swagger';
import { AVIS, type Avis } from '../domain/avis-prestataire.js';

export class ComptesDto {
  @ApiProperty({ description: 'Attestations demandées dans la période.' })
  demandees!: number;

  @ApiProperty({ description: 'Parmi elles, celles qui ont été utilisées.' })
  utilisees!: number;

  @ApiProperty()
  refusees!: number;
}

export class SyntheseDto extends ComptesDto {
  @ApiProperty()
  enAttente!: number;

  @ApiProperty()
  validees!: number;

  @ApiProperty({ description: 'Utilisées après leur dernier jour de validité.' })
  enRetard!: number;

  @ApiProperty({ description: 'Validées, jamais utilisées et périmées.' })
  perimees!: number;

  @ApiProperty({ description: 'Personnes différentes ayant fait une demande.' })
  personnes!: number;

  @ApiProperty({ description: 'Bénéficiaires actifs, avec ou sans demande.' })
  beneficiaires!: number;
}

export class MoisDto {
  @ApiProperty({ example: '2026-11' })
  mois!: string;

  @ApiProperty()
  demandees!: number;

  @ApiProperty({ description: 'Personnes différentes dans le mois : les mois ne s’additionnent pas.' })
  personnes!: number;
}

export class PrestationStatistiqueDto extends ComptesDto {
  @ApiProperty({ type: Number, nullable: true, description: 'null : attestations sans prestation.' })
  id!: number | null;

  @ApiProperty({ type: String, nullable: true, description: 'Nom actuel de la prestation.' })
  nom!: string | null;

  @ApiProperty()
  enRetard!: number;
}

export class MotifStatistiqueDto {
  @ApiProperty({ type: String, nullable: true, description: 'null : refus sans motif.' })
  libelle!: string | null;

  @ApiProperty()
  nombre!: number;
}

export class PrestationDuPrestataireDto extends ComptesDto {
  @ApiProperty({ type: Number, nullable: true, description: 'null : attestations sans prestation.' })
  id!: number | null;

  @ApiProperty()
  personnes!: number;
}

export class PrestataireStatistiqueDto extends ComptesDto {
  @ApiProperty()
  id!: number;

  @ApiProperty()
  nom!: string;

  @ApiProperty()
  ville!: string;

  @ApiProperty()
  personnes!: number;

  @ApiProperty({ enum: AVIS })
  avis!: Avis;

  @ApiProperty({ type: [String], description: 'Prestations que lui seul couvre dans sa ville.' })
  seulPour!: string[];

  @ApiProperty({
    type: [PrestationDuPrestataireDto],
    description: 'Prestations couvertes, même sans demande, et prestations demandées.',
  })
  prestations!: PrestationDuPrestataireDto[];
}

export class StatistiquesAttestationsDto {
  @ApiProperty({ type: SyntheseDto })
  synthese!: SyntheseDto;

  @ApiProperty({ type: [MoisDto], description: 'Tous les mois de la période, même sans demande.' })
  mois!: MoisDto[];

  @ApiProperty({ type: [PrestationStatistiqueDto] })
  prestations!: PrestationStatistiqueDto[];

  @ApiProperty({ type: [MotifStatistiqueDto] })
  motifsRefus!: MotifStatistiqueDto[];

  @ApiProperty({ type: [PrestataireStatistiqueDto] })
  prestataires!: PrestataireStatistiqueDto[];
}

const TYPES = ['AGENT', 'CONJOINT', 'ENFANT'] as const;

export class BeneficiaireStatistiqueDto extends ComptesDto {
  @ApiProperty()
  idp!: string;

  @ApiProperty()
  nom!: string;

  @ApiProperty()
  prenom!: string;

  @ApiProperty({ enum: TYPES })
  type!: (typeof TYPES)[number];

  @ApiProperty({ type: String, nullable: true, description: 'Prestation la plus demandée, hors demandes sans prestation.' })
  prestation!: string | null;

  @ApiProperty({ type: String, format: 'date', nullable: true })
  derniereDemande!: string | null;
}

export class LigneBeneficiaireDto extends ComptesDto {
  @ApiProperty({ type: String, nullable: true, description: 'null : demandes sans prestation.' })
  prestation!: string | null;

  @ApiProperty()
  prestataireId!: number;

  @ApiProperty()
  prestataire!: string;

  @ApiProperty()
  ville!: string;

  @ApiProperty({ format: 'date' })
  derniereDemande!: string;
}

export class DetailBeneficiaireDto {
  @ApiProperty()
  idp!: string;

  @ApiProperty()
  nom!: string;

  @ApiProperty()
  prenom!: string;

  @ApiProperty({ enum: TYPES })
  type!: (typeof TYPES)[number];

  @ApiProperty({ type: [LigneBeneficiaireDto], description: 'Une ligne par prestation et prestataire.' })
  lignes!: LigneBeneficiaireDto[];
}
