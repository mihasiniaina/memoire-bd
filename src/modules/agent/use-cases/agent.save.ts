import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { AgentRepository } from '../repositories/agent.repository.js';
import { PersonneRepository } from '../../personne/repositories/personne.repository.js';
import { BeneficiaryRepository } from '../../beneficiary/repositories/beneficiary.repository.js';
import { AgentType } from '../types/agent.types.js';
import type { AgentUseCaseTypes } from '../types/use-case.agent.types.js';
import type { CreateAgent } from '../types/agent.types.js';
import type { CreatePersonne } from '../../personne/personne.types.js';
import type { CreateBeneficiary } from '../../beneficiary/types/beneficiary.types.js';
import { NotificationService } from '../../notification/notification.service.js';

/** Création d'un agent. */
@Injectable()
export class SaveAgentUseCase {
  constructor(
    private readonly prisma: PrismaService,
    private readonly personneRepository: PersonneRepository,
    private readonly agentRepository: AgentRepository,
    private readonly beneficiaryRepository: BeneficiaryRepository,
    private readonly notifications: NotificationService,
  ) {}

  /** Sépare l'entrée en données de personne et d'agent ; déduit le type d'agent de la catégorie. */
  private splitInput(input: AgentUseCaseTypes): {
    personne: CreatePersonne;
    agent: Omit<CreateAgent, 'id'>;
  } {
    const personne: CreatePersonne = {
      nom: input.nom,
      prenom: input.prenom,
      dateNaissance: input.dateNaissance,
      sexe: input.sexe,
    };

    const agent: Omit<CreateAgent, 'id'> = {
      matricule: input.matricule,
      observationMatricule: input.observationMatricule,
      carteProfessionnellePath: input.carteProfessionnellePath,
      dateEntree: input.dateEntree,
      fonction: input.fonction,
      categorieID: input.categorieID,
      serviceID: input.codeService,
      statutPEC: input.statutPEC,
      agentType:
        input.backOfficeFrontOffice == 'RETRAITE'
          ? AgentType.AGENT_RETRAITE
          : AgentType.AGENT_ACTIF,
      structureID: input.structureID,
    };

    return { personne, agent };
  }

  /**
   * Crée la personne, l'agent et son bénéficiaire (famille `AGENT`) dans une même
   * transaction, puis enregistre la notification `AGENT_CREE`.
   *
   * @param input - Données de l'agent, avec le chemin de la carte professionnelle.
   * @returns L'entrée reçue.
   */
  async execute(input: AgentUseCaseTypes): Promise<AgentUseCaseTypes> {
    const { personne, agent } = this.splitInput(input);

    await this.prisma.$transaction(async (tx) => {
      const createdPersonne = await this.personneRepository.create(
        personne,
        tx,
      );

      await this.agentRepository.create(
        { ...agent, id: createdPersonne.id },
        tx,
      );
      const beneficiary: CreateBeneficiary = {
        id: createdPersonne.id,
        codeFamille: 'AGENT',
        agentMatricule: input.matricule,
      };
      await this.beneficiaryRepository.create(beneficiary, tx);
      await this.notifications.enregistrer(
        {
          type: 'AGENT_CREE',
          ressourceId: String(input.matricule),
          libelle: `${input.nom} ${input.prenom} (${input.matricule})`,
        },
        tx,
      );
    });
    this.notifications.publier();
    return input;
  }
}
