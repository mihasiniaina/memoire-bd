import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  RoleElementSuppression,
  StatutDemandeSuppression,
} from '../../../generated/prisma/enums.js';
import {
  RESSOURCES_RACINES,
  type RacineSuppression,
} from '../domain/graphe-suppression.js';

/** `?avecFilles=false` arrive en texte : seule la valeur « false » désactive. */
const versBooleen = ({ value }: { value: unknown }) =>
  value === undefined ? undefined : !(value === false || value === 'false');

export class CibleSuppressionDto {
  @ApiProperty({ enum: RESSOURCES_RACINES, example: 'agent' })
  @IsIn(RESSOURCES_RACINES)
  ressource!: RacineSuppression;

  @ApiProperty({
    example: '1042',
    description:
      'Identifiant connu de l’interface : matricule pour un agent, code pour une agence, une direction ou un service, id sinon.',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  identifiant!: string;

  @ApiPropertyOptional({
    default: true,
    description:
      'Entraîner aussi les éléments dépendants. Sans cela, la demande est refusée s’il en existe.',
  })
  @IsOptional()
  @Transform(versBooleen)
  @IsBoolean()
  avecFilles?: boolean;
}

export class CreerDemandeSuppressionDto extends CibleSuppressionDto {
  @ApiProperty({ example: 'Agent en double, créé par erreur.' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  motif!: string;
}

/** Corps du rejet d'une demande ; l'approbation n'a pas de commentaire. */
export class DecisionDemandeSuppressionDto {
  @ApiPropertyOptional({ example: 'Agent encore en activité.' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  commentaire?: string;
}

export class ListeDemandesQueryDto {
  @ApiPropertyOptional({ enum: StatutDemandeSuppression })
  @IsOptional()
  @IsEnum(StatutDemandeSuppression)
  statut?: StatutDemandeSuppression;

  @ApiPropertyOptional({ type: Number, default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @ApiPropertyOptional({ type: Number, default: 20, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  taille = 20;
}

export class ActeurDto {
  @ApiProperty() id!: number;
  @ApiProperty({ example: 'Andrews R.' }) nom!: string;
}

export class ElementArbreDto {
  @ApiProperty({ example: 'agent' }) modele!: string;
  @ApiProperty({ example: 'Agent' }) type!: string;
  @ApiProperty({ example: '12' }) identifiant!: string;
  @ApiProperty({ enum: RoleElementSuppression }) role!: RoleElementSuppression;
  @ApiProperty({ type: String, nullable: true, example: 'agent:12' })
  parent!: string | null;
  @ApiProperty({ example: 'RAKOTO Jean (matricule 1042)' }) libelle!: string;
}

export class ElementDemandeDto extends ElementArbreDto {
  @ApiProperty({ example: 'agent:12', description: 'Clé de l’élément dans l’arbre.' })
  cle!: string;
}

export class DemandeSuppressionResumeDto {
  @ApiProperty() id!: number;
  @ApiProperty({ example: 'agent' }) racineModele!: string;
  @ApiProperty({ example: 'Agent' }) racineType!: string;
  @ApiProperty({ example: 'RAKOTO Jean (matricule 1042)' }) racineLibelle!: string;
  @ApiProperty() avecFilles!: boolean;
  @ApiProperty() motif!: string;
  @ApiProperty({ enum: StatutDemandeSuppression }) statut!: StatutDemandeSuppression;
  @ApiProperty({ type: ActeurDto }) demandeePar!: ActeurDto;
  @ApiProperty({ type: String, format: 'date-time' }) demandeeLe!: string;
  @ApiProperty({ type: ActeurDto, nullable: true }) decideePar!: ActeurDto | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  decideeLe!: string | null;
  @ApiProperty({ type: String, nullable: true }) commentaireDecision!: string | null;
  @ApiProperty({ description: 'Nombre de lignes entraînées.' }) nombreElements!: number;
}

export class DemandeSuppressionDto extends DemandeSuppressionResumeDto {
  @ApiProperty({ type: ElementDemandeDto, isArray: true })
  elements!: ElementDemandeDto[];
}

export class PageDemandesSuppressionDto {
  @ApiProperty() total!: number;
  @ApiProperty() page!: number;
  @ApiProperty() taille!: number;
  @ApiProperty({ type: DemandeSuppressionResumeDto, isArray: true })
  demandes!: DemandeSuppressionResumeDto[];
}
