import { IsOptional } from 'class-validator';
import { Libelle } from '../../../common/validators/libelle.validators.js';

export class CreateLieuDto {
  @Libelle()
  nom!: string;
}

export class UpdateLieuDto {
  @IsOptional()
  @Libelle()
  nom?: string;
}
