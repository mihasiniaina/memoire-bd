import { ConflictException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { AgentRepository } from '../repositories/agent.repository.js';
import { NotificationService } from '../../notification/notification.service.js';

/** Mise à la retraite d'un agent. */
@Injectable()
export class RetireAgentUseCase {
    constructor(
        private readonly prisma: PrismaService,
        private readonly agentRepository: AgentRepository,
    private readonly notifications: NotificationService,
  ) {}

    /**
     * Passe l'agent en retraite dans une transaction et enregistre la notification
     * `AGENT_MODIFIE`.
     *
     * @param matricule - Matricule de l'agent.
     * @throws RecordNotFoundError si le matricule n'existe pas.
     * @throws ConflictException (409) si l'agent est déjà retraité.
     */
    async retireAgent(matricule: number): Promise<void> {
        await this.prisma.$transaction(async (tx) => {
            const existingAgent = await this.agentRepository.findByMatricule(
                matricule,
                tx,
            );
        
            const retraite = await this.agentRepository.retireAgent(existingAgent.id, tx);
            if (!retraite) {
                // A6 : une seconde mise à la retraite était acceptée sans rien signaler.
                throw new ConflictException(`L’agent ${matricule} est déjà à la retraite.`);
            }
            const personne = await tx.personne.findUnique({
                where: { id: existingAgent.id },
                select: { nom: true, prenom: true },
            });
            await this.notifications.enregistrer(
                {
                    type: 'AGENT_MODIFIE',
                    ressourceId: String(matricule),
                    libelle: personne
                        ? `${personne.nom} ${personne.prenom} (${matricule})`
                        : `Agent ${matricule}`,
                    payload: { champsModifies: ['agentType'], retraite: true },
                },
                tx,
            );
        });
        this.notifications.publier();
    }

}