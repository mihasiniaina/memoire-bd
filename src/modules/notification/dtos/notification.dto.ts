import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsEnum,
  IsInt,
  IsOptional,
  Matches,
  Max,
  Min,
} from 'class-validator';
import {
  ActionNotification,
  NiveauNotification,
  StatutNotification,
} from '../../../generated/prisma/client.js';

const ENTIER_POSITIF = /^\d{1,19}$/;

export class ListeNotificationsQueryDto {
  @ApiPropertyOptional({ enum: StatutNotification })
  @IsOptional()
  @IsEnum(StatutNotification)
  statut?: StatutNotification;

  @ApiPropertyOptional({
    description: 'Curseur renvoyé par la page précédente (id de notification).',
  })
  @IsOptional()
  @Matches(ENTIER_POSITIF)
  curseur?: string;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  taille: number = 20;
}

export class NotificationDto {
  @ApiProperty({ description: 'Identifiant (entier en texte).' }) id!: string;
  @ApiProperty() type!: string;
  @ApiProperty({ enum: ActionNotification }) action!: ActionNotification;
  @ApiProperty({ enum: NiveauNotification, enumName: 'NiveauNotification' })
  niveau!: NiveauNotification;
  @ApiProperty() ressourceType!: string;
  @ApiProperty({ type: String, nullable: true }) ressourceId!: string | null;
  @ApiProperty() cliquable!: boolean;
  @ApiProperty() titre!: string;
  @ApiProperty() message!: string;
  @ApiProperty({ type: 'object', additionalProperties: true })
  payload!: Record<string, unknown>;
  @ApiProperty({ type: String, nullable: true }) acteurNom!: string | null;
  @ApiProperty() creeeLe!: string;
  @ApiProperty({ enum: StatutNotification }) statut!: StatutNotification;
  @ApiProperty({ type: String, nullable: true }) lueLe!: string | null;
}

export class PageNotificationsDto {
  @ApiProperty({ type: NotificationDto, isArray: true })
  notifications!: NotificationDto[];

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'À renvoyer dans `curseur` pour la page suivante ; nul en fin de liste.',
  })
  curseurSuivant!: string | null;
}

export class CompteurNotificationsDto {
  @ApiProperty() nonLues!: number;
}

export class LectureOuverturePanneauDto {
  @ApiProperty({
    type: String,
    isArray: true,
    description: 'Ids des notifications affichées dans le panneau.',
  })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(100)
  @Matches(ENTIER_POSITIF, { each: true })
  ids!: string[];
}

export class ResultatLectureDto {
  @ApiProperty({ description: 'Nombre de notifications passées à LUE.' })
  marquees!: number;
}
