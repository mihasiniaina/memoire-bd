import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { StatutInvitation } from '../../../../generated/prisma/enums.js';

export class FiltresInvitationsDto {
  @IsOptional()
  @IsEnum(StatutInvitation, { message: 'Le statut d’invitation est invalide.' })
  statut?: StatutInvitation;

  @IsOptional()
  @IsString({ message: 'L’adresse e-mail doit être une chaîne.' })
  @MaxLength(254)
  email?: string;
}

export class InvitationResponseDto {
  @ApiProperty()
  id!: number;

  @ApiProperty()
  email!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  keycloakId!: string | null;

  @ApiProperty({ enum: StatutInvitation })
  statut!: StatutInvitation;

  @ApiProperty()
  expireLe!: Date;

  @ApiPropertyOptional({ type: Date, nullable: true })
  envoyeeLe!: Date | null;

  @ApiPropertyOptional({ type: Date, nullable: true })
  accepteeLe!: Date | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  derniereErreur!: string | null;

  @ApiPropertyOptional({ type: Number, nullable: true })
  utilisateurId!: number | null;

  @ApiPropertyOptional({ type: Number, nullable: true })
  creeeParId!: number | null;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty()
  updatedAt!: Date;
}
