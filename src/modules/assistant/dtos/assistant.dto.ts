import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean, IsInt, IsNotEmpty, IsObject, IsString, IsUUID, IsOptional, MaxLength, Min, ValidateIf,
} from 'class-validator';
import { StatutActionAssistant } from '../../../generated/prisma/enums.js';

export class QuestionDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Absent : nouvelle conversation.' })
  @IsOptional()
  @IsUUID()
  conversationId?: string;

  @ApiProperty({ maxLength: 2000 })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  question!: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Élément ouvert à l’écran.' })
  @IsOptional()
  @IsUUID()
  elementId?: string;
}

export class LignePropositionDto {
  @ApiProperty()
  champ!: string;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'Absent pour une création.' })
  avant?: string | null;

  @ApiProperty({ type: String, nullable: true })
  apres!: string | null;
}

export class ActionAssistantDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  titre!: string;

  @ApiProperty({ type: [LignePropositionDto] })
  lignes!: LignePropositionDto[];

  @ApiProperty({ enum: StatutActionAssistant, enumName: 'StatutActionAssistant' })
  statut!: StatutActionAssistant;

  @ApiProperty({ type: String, nullable: true, description: 'Résultat ou motif de l’échec.' })
  resultat!: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  expireLe!: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  creeLe!: Date;
}

export class ElementResumeDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  titre!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  creeLe!: Date;
}

export class ElementDto extends ElementResumeDto {
  @ApiProperty({ description: 'HTML écrit par le modèle : à ouvrir seulement dans un cadre isolé.' })
  html!: string;
}

/** Appel venu d'un élément interactif. Les arguments sont vérifiés par l'outil. */
export class AppelElementDto {
  @ApiProperty()
  @IsString()
  @MaxLength(64)
  outil!: string;

  @ApiProperty({ type: 'object', additionalProperties: true })
  @IsObject()
  arguments!: Record<string, unknown>;
}

export class DonneesElementDto {
  @ApiProperty({ type: 'object', additionalProperties: true })
  resultat!: unknown;
}

export class ConversationResumeDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  titre!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  activeLe!: Date;

  @ApiProperty()
  epinglee!: boolean;
}

/** Recherche dans le corps : un nom de personne ne doit pas passer dans l'adresse. */
export class RechercheConversationsDto {
  @ApiPropertyOptional({ maxLength: 120, description: 'Mots du titre, d’une question ou d’une réponse.' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  texte?: string;

  @ApiPropertyOptional({ minimum: 1, default: 1 })
  @IsOptional()
  @IsInt()
  @Min(1)
  page?: number;
}

export class PageConversationsDto {
  @ApiProperty({ type: [ConversationResumeDto] })
  conversations!: ConversationResumeDto[];

  @ApiProperty({ description: 'Vrai s’il reste des conversations plus anciennes.' })
  suite!: boolean;
}

/** Champs absents : inchangés. `null` est refusé. */
export class ModifierConversationDto {
  @ApiPropertyOptional({ minLength: 1, maxLength: 120 })
  @ValidateIf((_, valeur) => valeur !== undefined)
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  titre?: string;

  @ApiPropertyOptional()
  @ValidateIf((_, valeur) => valeur !== undefined)
  @IsBoolean()
  epinglee?: boolean;
}

export class MessageAssistantDto {
  @ApiProperty({ enum: ['UTILISATEUR', 'ASSISTANT'] })
  role!: 'UTILISATEUR' | 'ASSISTANT';

  @ApiProperty()
  texte!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  creeLe!: Date;
}

export class ConversationDto extends ConversationResumeDto {
  @ApiProperty({ type: [MessageAssistantDto] })
  messages!: MessageAssistantDto[];

  @ApiProperty({ type: [ActionAssistantDto] })
  actions!: ActionAssistantDto[];

  @ApiProperty({ type: [ElementResumeDto] })
  elements!: ElementResumeDto[];
}

/** Ce que l'assistant sait faire, et ce que les droits de l'utilisateur permettent. */
export class CapaciteDto {
  @ApiProperty({ description: 'Nom technique de l’outil.' })
  nom!: string;

  @ApiProperty()
  titre!: string;

  @ApiProperty({ enum: ['consultation', 'action'] })
  genre!: 'consultation' | 'action';

  @ApiProperty({ type: [String], description: 'Noms des droits manquants ; vide si la fonction est permise.' })
  droitsManquants!: string[];
}
