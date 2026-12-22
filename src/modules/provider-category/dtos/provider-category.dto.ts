import { IsOptional } from 'class-validator';
import { Libelle } from '../../../common/validators/libelle.validators.js';

export class CreateProviderCategoryDto {
  @Libelle()
  nom!: string;
}

export class UpdateProviderCategoryDto {
  @IsOptional()
  @Libelle()
  nom?: string;
}
