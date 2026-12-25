import { PartialType } from '@nestjs/mapped-types';
import { IsIn, IsInt, IsNotEmpty, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { PeriodeMoisQueryDto } from '../../../common/dtos/periode-mois.dto.js';
import { CreateAgentCategoryDto } from '../../agent-category/dtos/agent-category.dto.js';
import { CreateLieuDto } from '../../location/dtos/location.dto.js';
import { UpdateAgenceDto } from '../../organizational-structure/dtos/agence.dto.js';
import { UpdateDirectionDto } from '../../organizational-structure/dtos/direction.dto.js';
import { UpdateServiceCodeDirectionDto, UpdateServiceNomDto } from '../../organizational-structure/dtos/service.dto.js';
import { CreatePrestationDto } from '../../prestation/dtos/prestation.dto.js';
import { CreateProviderCategoryDto } from '../../provider-category/dtos/provider-category.dto.js';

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
