import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { EnfantRepository } from '../repositories/enfant.repository.js';
import { PersonneRepository } from '../../personne/repositories/personne.repository.js';
import { BeneficiaryRepository } from '../../beneficiary/repositories/beneficiary.repository.js';
import type { CreateEnfant } from '../types/enfant.types.js';
import type { CreateBeneficiary } from '../../beneficiary/types/beneficiary.types.js';
import { NotificationService } from '../../notification/notification.service.js';

/** Création d'un enfant d'agent. */
@Injectable()
export class SaveEnfantUseCase {
  constructor(
    private readonly prisma: PrismaService,
    private readonly personneRepository: PersonneRepository,
    private readonly enfantRepository: EnfantRepository,
    private readonly beneficiaryRepository: BeneficiaryRepository,
    private readonly notifications: NotificationService,
  ) {}

  /**
   * Crée la personne, l'enfant et son bénéficiaire (famille `ENFANT`) dans une
   * transaction, puis enregistre la notification `FAMILLE_AGENT_CREE`.
   *
   * @param input - Identité, matricule de l'agent et chemin de la carte sociale.
   * @returns L'identifiant de la personne créée.
   */
  async execute(input: CreateEnfant): Promise<number> {
    const { personne, agentMatricule, carteSocialePath } = input;

    return this.prisma.$transaction(async (tx) => {
      const createdPersonne = await this.personneRepository.create(
        personne,
        tx,
      );
      const enfant = await this.enfantRepository.create(
        { id: createdPersonne.id, agentMatricule, carteSocialePath },
        tx,
      );
      const beneficiary: CreateBeneficiary = {
        id: createdPersonne.id,
        codeFamille: 'ENFANT',
        numEnfant: enfant.numEnfant,
        agentMatricule: enfant.familleAgent.agentMatricule,
      };
      await this.beneficiaryRepository.create(beneficiary, tx);
      await this.notifications.enregistrer(
        {
          type: 'FAMILLE_AGENT_CREE',
          ressourceId: String(enfant.familleAgent.agentMatricule),
          libelle: `${personne.nom} ${personne.prenom} (enfant de l’agent ${enfant.familleAgent.agentMatricule})`,
          payload: { membre: 'enfant', membreId: createdPersonne.id },
        },
        tx,
      );
      return createdPersonne.id;
    }).then((id) => {
      this.notifications.publier();
      return id;
    });
  }
}
