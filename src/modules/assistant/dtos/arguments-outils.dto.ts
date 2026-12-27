import { OmitType, PartialType } from '@nestjs/mapped-types';
import { ArrayNotEmpty, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { PeriodeMoisQueryDto } from '../../../common/dtos/periode-mois.dto.js';
import { CreateAgentCategoryDto } from '../../agent-category/dtos/agent-category.dto.js';
import { AgentInputDto, AgentUpdateDto } from '../../agent/dtos/agent.dto.js';
import { ConjointInputDto, UpdatePartialFamilleAgentDto } from '../../agent-family/dtos/famille-agent.dto.js';
import { CreateAttestationDto } from '../../attestation/dtos/create-attestation.dto.js';
import { RejectAttestationDto } from '../../attestation/dtos/reject-attestation.dto.js';
import { UpdatePartialAttestationDto } from '../../attestation/dtos/update-attestation.dto.js';
import { UseAttestationDto } from '../../attestation/dtos/use-attestation.dto.js';
import { UpdateObservationBeneficiaryDto } from '../../beneficiary/dtos/update-observation-beneficiary.dto.js';
import { CreateLieuDto } from '../../location/dtos/location.dto.js';
import { UpdateAgenceDto } from '../../organizational-structure/dtos/agence.dto.js';
import { UpdateDirectionDto } from '../../organizational-structure/dtos/direction.dto.js';
import { UpdateServiceCodeDirectionDto, UpdateServiceNomDto } from '../../organizational-structure/dtos/service.dto.js';
import { CreatePrestationDto, NomsPrestation } from '../../prestation/dtos/prestation.dto.js';
import { CreateProviderCategoryDto } from '../../provider-category/dtos/provider-category.dto.js';
import { CreateProviderDto, UpdateProviderDto } from '../../provider/dtos/provider.dto.js';
import { ETATS_CONVENTION, type EtatConvention } from '../domain/convention.js';
import { ETATS, type EtatAffiche } from '../domain/etat-affiche.js';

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
  @IsOptional() @IsIn(ETATS_CONVENTION) convention?: EtatConvention;
}

export class RechercheAttestationsArgs extends PartialType(PeriodeMoisQueryDto) {
  @IsOptional() @IsIn(ETATS) etat?: EtatAffiche;
  @IsOptional() @IsString() idpBeneficiaire?: string;
  @IsOptional() @IsInt() @Min(1) prestataireID?: number;
}

export class StatistiquesBeneficiaireArgs extends PeriodeMoisQueryDto {
  @IsString() @IsNotEmpty() idpBeneficiaire!: string;
}

export class JournalArgs extends PeriodeMoisQueryDto {
  @IsInt() @Min(1) @Max(1000) page!: number;
}

export const LECTURES_NOTIFICATIONS = ['NON_LUE', 'LUE'] as const;

export class NotificationsArgs {
  @IsOptional() @IsIn(LECTURES_NOTIFICATIONS) statut?: (typeof LECTURES_NOTIFICATIONS)[number];
}

export const REFERENTIELS = [
  'lieux', 'prestations', 'categories_agents', 'categories_prestataires', 'agences', 'directions', 'services',
] as const;

export class ReferentielArgs {
  @IsIn(REFERENTIELS) liste!: (typeof REFERENTIELS)[number];
}

/** Modifications : l'élément est désigné par son nom ou son code, choisi dans la liste. */
export class ModifierLieuArgs extends CreateLieuDto {
  @IsString() @IsNotEmpty() lieu!: string;
}
export class ModifierPrestationArgs extends CreatePrestationDto {
  @IsString() @IsNotEmpty() prestation!: string;
}
export class ModifierCategorieAgentArgs extends CreateAgentCategoryDto {
  @IsString() @IsNotEmpty() categorieAgent!: string;
}
export class ModifierCategoriePrestataireArgs extends CreateProviderCategoryDto {
  @IsString() @IsNotEmpty() categoriePrestataire!: string;
}
export class ModifierAgenceArgs extends UpdateAgenceDto {
  @IsString() @IsNotEmpty() agence!: string;
}
export class ModifierDirectionArgs extends UpdateDirectionDto {
  @IsString() @IsNotEmpty() direction!: string;
}
export class RenommerServiceArgs extends UpdateServiceNomDto {
  @IsString() @IsNotEmpty() service!: string;
}
export class RattacherServiceArgs extends UpdateServiceCodeDirectionDto {
  @IsString() @IsNotEmpty() service!: string;
}

/** Longueurs vérifiées par le champ. La colonne du service ne prend que 50 caractères, alors que la route en accepte 255 (E21). */
export const SERVICE_MAX = 50;
export const OBSERVATION_MAX = 1000;

export class AttestationArgs {
  @IsInt() @Min(1) attestation!: number;
}
export class DemanderAttestationArgs extends CreateAttestationDto {}
export class ModifierAttestationArgs extends UpdatePartialAttestationDto {
  @IsInt() @Min(1) attestation!: number;
}
export class RefuserAttestationArgs extends RejectAttestationDto {
  @IsInt() @Min(1) attestation!: number;
}
export class UtiliserAttestationArgs extends UseAttestationDto {
  @IsInt() @Min(1) attestation!: number;
}
export class ObservationArgs extends UpdateObservationBeneficiaryDto {
  @IsString() @IsNotEmpty() idpBeneficiaire!: string;
}

export class PrestataireArgs {
  @IsInt() @Min(1) prestataireID!: number;
}
/** Prestations par leur nom : une nouvelle n'a pas encore d'identifiant. */
export class CreerPrestataireArgs extends OmitType(CreateProviderDto, ['prestationIDs', 'nouvellesPrestations']) {
  @NomsPrestation() @ArrayNotEmpty() prestations!: string[];
}
export class ModifierPrestataireArgs extends OmitType(UpdateProviderDto, ['prestationIDs', 'nouvellesPrestations']) {
  @IsInt() @Min(1) prestataireID!: number;
  @IsOptional() @NomsPrestation() @ArrayNotEmpty() prestations?: string[];
}

/** Une personne est désignée par son IDP ; un agent peut l'être aussi par son matricule. */
export class AgentArgs {
  @IsString() @IsNotEmpty() agent!: string;
}
export const SITUATIONS = ['EN_ACTIVITE', 'RETRAITE'] as const;
export class ListeAgentsArgs {
  @IsOptional() @IsString() @MaxLength(100) structure?: string;
  @IsOptional() @IsString() @MaxLength(100) service?: string;
  @IsOptional() @IsIn(SITUATIONS) situation?: (typeof SITUATIONS)[number];
}
export class CreerAgentArgs extends AgentInputDto {}
export class ModifierAgentArgs extends AgentUpdateDto {
  @IsString() @IsNotEmpty() agent!: string;
}
export class AjouterMembreArgs extends OmitType(ConjointInputDto, ['agentMatricule']) {
  @IsString() @IsNotEmpty() agent!: string;
}
export class MembreArgs {
  @IsString() @IsNotEmpty() personne!: string;
}
export class ModifierMembreArgs extends UpdatePartialFamilleAgentDto {
  @IsString() @IsNotEmpty() personne!: string;
}
