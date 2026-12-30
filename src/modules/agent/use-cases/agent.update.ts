import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { RecordNotFoundError } from '../../../common/errors/database.errors.js';
import { AgentRepository } from '../repositories/agent.repository.js';
import { PersonneRepository } from '../../personne/repositories/personne.repository.js';
import { AgentType } from '../types/agent.types.js';
import type {
  AgentUpdatePartial,
  AgentUpdateProfCard,
} from '../types/use-case.agent.types.js';
import type { UpdatePartialAgent } from '../types/agent.types.js';
import type { UpdatePartialPersonne } from '../../personne/personne.types.js';
import { FileStorageService } from '../../../infrastructure/storage/file-storage.service.js';
import { NotificationService, champsFournis } from '../../notification/notification.service.js';
import { verifierVersion } from '../../../common/concurrence/version.js';

/** Modification d'un agent et de sa carte professionnelle. */
@Injectable()
export class UpdateAgentUseCase {
  constructor(
    private readonly prisma: PrismaService,
    private readonly personneRepository: PersonneRepository,
    private readonly agentRepository: AgentRepository,
    private readonly fileStorage: FileStorageService,
    private readonly notifications: NotificationService,
  ) {}

  /** Sépare l'entrée en champs de personne et d'agent ; le type d'agent n'est calculé que si la catégorie est fournie. */
  private splitPartialInput(input: AgentUpdatePartial): {
    personne: UpdatePartialPersonne;
    agent: UpdatePartialAgent;
  } {
    const personne: UpdatePartialPersonne = {
      nom: input.nom,
      prenom: input.prenom,
      dateNaissance: input.dateNaissance,
      sexe: input.sexe,
    };

    const agent: UpdatePartialAgent = {
      matricule: input.matricule,
      observationMatricule: input.observationMatricule,
      dateEntree: input.dateEntree,
      fonction: input.fonction,
      categorieID: input.categorieID,
      codeService: input.codeService,
      statutPEC: input.statutPEC,
      agentType:
        input.backOfficeFrontOffice === undefined
          ? undefined
          : input.backOfficeFrontOffice === 'RETRAITE'
            ? AgentType.AGENT_RETRAITE
            : AgentType.AGENT_ACTIF,
      structureID: input.structureID,
    };

    return { personne, agent };
  }

  /**
   * Modifie l'agent et sa personne dans une transaction, puis enregistre la
   * notification `AGENT_MODIFIE` avec les champs fournis.
   *
   * @param input - Matricule et champs à modifier.
   * @throws RecordNotFoundError si l'agent ou la personne n'existe pas.
   * @throws BadRequestException (400) pour mettre à la retraite un agent actif : `RetireAgentUseCase` le fait.
   * @throws PreconditionFailedException (412) si `version` ne correspond plus.
   */
  async updatePartial(input: AgentUpdatePartial, version?: Date): Promise<void> {
    const { personne, agent } = this.splitPartialInput(input);

    await this.prisma.$transaction(async (tx) => {
      await verifierVersion(tx, '"personnel"."agents"', 'matricule', input.matricule, version);
      const existingAgent = await this.agentRepository.findByMatricule(
        input.matricule,
        tx,
      );
      if (!existingAgent) throw new RecordNotFoundError('Agent');
      if (
        agent.agentType === AgentType.AGENT_RETRAITE &&
        existingAgent.agentType !== AgentType.AGENT_RETRAITE
      ) {
        throw new BadRequestException(
          'La mise à la retraite ne passe pas par la modification : utilisez l’action « Mettre à la retraite », qui retire aussi la structure, le service et la fonction.',
        );
      }

      // E41 : un service dépend de sa direction. L'agent qui en part ne le garde pas.
      const retirerService = agent.structureID != null && agent.structureID !== existingAgent.structureID && agent.codeService == null;

      // La version est celle de la ligne agent : on la fait avancer même quand seuls
      // des champs de la personne (nom, prénom…) changent.
      await this.agentRepository.updatePartial(
        existingAgent.id,
        { ...agent, retirerService, updatedAt: new Date() },
        tx,
      );
      await this.personneRepository.update(existingAgent.id, personne, tx);

      const updatedPersonne = await this.personneRepository.findById(
        existingAgent.id,
        tx,
      );
      if (!updatedPersonne) throw new RecordNotFoundError('Person');
      await this.notifications.enregistrer(
        {
          type: 'AGENT_MODIFIE',
          ressourceId: String(input.matricule),
          libelle: `${updatedPersonne.nom} ${updatedPersonne.prenom} (${input.matricule})`,
          payload: { champsModifies: champsFournis({ ...personne, ...agent }) },
        },
        tx,
      );
    });
    this.notifications.publier();
  }

  /**
   * Enregistre le nouveau chemin de la carte et la notification `AGENT_MODIFIE`,
   * puis supprime l'ancienne image du disque.
   *
   * @param input - Matricule et chemin de la nouvelle carte.
   * @throws RecordNotFoundError si l'agent n'existe pas.
   */
  async updateProfessionalCard(input: AgentUpdateProfCard): Promise<void> {
    const oldPath = await this.prisma.$transaction(async (tx) => {
      const existingAgent = await this.agentRepository.findByMatricule(
        input.matricule,
        tx,
      );
      if (!existingAgent) throw new RecordNotFoundError('Agent');

      await this.agentRepository.updateProfCard(
        existingAgent.id,
        input.carteProfessionnellePath,
        tx,
      );

      await this.notifications.enregistrer(
        {
          type: 'AGENT_MODIFIE',
          ressourceId: String(input.matricule),
          libelle: `Agent ${input.matricule}`,
          payload: { champsModifies: ['carteProfessionnelle'] },
        },
        tx,
      );
      return existingAgent.carteProfessionnellePath;
    });
    this.notifications.publier();

    if (oldPath && oldPath !== input.carteProfessionnellePath) {
      await this.fileStorage.deleteImage(oldPath);
    }
  }
}
