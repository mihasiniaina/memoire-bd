import { Injectable } from '@nestjs/common';
import type { PeriodeMois } from '../../common/utils/periode-mois.js';
import { jugerPrestataires } from './domain/avis-prestataire.js';
import type { StatistiquesAttestationsDto } from './dtos/statistiques.dto.js';
import { StatistiquesRepository } from './repositories/statistiques.repository.js';

/** Chiffres généraux et avis sur les prestataires, les mêmes pour la page et l'assistant. */
@Injectable()
export class StatistiquesService {
  constructor(private readonly statistiques: StatistiquesRepository) {}

  async attestations(periode: PeriodeMois): Promise<StatistiquesAttestationsDto> {
    const { prestataires, ...reste } = await this.statistiques.attestations(periode);
    const avis = jugerPrestataires(prestataires);
    return {
      ...reste,
      prestataires: prestataires.map(({ recent: _interne, ...p }, i) => ({ ...p, avis: avis[i] })),
    };
  }
}
