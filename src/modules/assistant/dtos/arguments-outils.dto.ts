import { OmitType, PartialType, PickType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsNotEmpty, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { PeriodeMoisQueryDto } from '../../../common/dtos/periode-mois.dto.js';
import { AgentInputDto } from '../../agent/dtos/agent.dto.js';
import { RejectAttestationDto } from '../../attestation/dtos/reject-attestation.dto.js';
import { CreerDemandeSuppressionDto } from '../../suppression/dtos/demande-suppression.dto.js';

/** Arguments des outils. Les DTO de l'API sont repris dès qu'ils existent. */

export class RechercheTexteArgs {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  recherche!: string;
}

export class RecherchePrestatairesArgs {
  @IsOptional() @IsString() @MaxLength(100) nom?: string;
  @IsOptional() @IsString() @MaxLength(100) ville?: string;
  @IsOptional() @IsString() @MaxLength(100) prestation?: string;
}

export const ETATS = ['EN_ATTENTE', 'VALIDEE', 'REFUSEE', 'UTILISEE', 'EXPIREE'] as const;

export class RechercheAttestationsArgs extends PartialType(PeriodeMoisQueryDto) {
  @IsOptional() @IsIn(ETATS) etat?: (typeof ETATS)[number];
  @IsOptional() @IsString() idpBeneficiaire?: string;
  @IsOptional() @IsInt() @Min(1) prestataireID?: number;
}

export class StatistiquesBeneficiaireArgs extends PeriodeMoisQueryDto {
  @IsString() @IsNotEmpty() idpBeneficiaire!: string;
}

export class JournalArgs extends PeriodeMoisQueryDto {
  @IsInt() @Min(1) @Max(1000) page!: number;
}

export class IdentifiantArgs {
  @IsInt() @Min(1) id!: number;
}

export class RefuserAttestationArgs extends RejectAttestationDto {
  @IsInt() @Min(1) id!: number;
}

/** Champs d'un agent modifiables par l'assistant ; l'affectation reste dans la page. */
export class ModifierAgentArgs extends PartialType(
  PickType(AgentInputDto, ['nom', 'prenom', 'fonction', 'observationMatricule'] as const),
) {
  @Type(() => Number) @IsInt() @Min(1) matricule!: number;
}

export class NomArgs {
  @IsString() @IsNotEmpty() @MaxLength(100) nom!: string;
}

/** `avecFilles` est retiré : la proposition montre toujours tout ce qui serait supprimé. */
export class DemanderSuppressionArgs extends OmitType(CreerDemandeSuppressionDto, ['avecFilles'] as const) {}
