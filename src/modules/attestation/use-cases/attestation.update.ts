import { Injectable, UnprocessableEntityException } from '@nestjs/common';
import { AttestationRepository } from '../repositories/attestation.repository.js';
import { AttestationPdfService } from '../services/attesatation-pdf.service.js';
import { BeneficiaryRepository } from '../../beneficiary/repositories/beneficiary.repository.js';
import { ProviderRepository } from '../../provider/repositories/provider.repository.js';
import { StructureOrganisationnelleRepository } from '../../organizational-structure/repositories/structure-orga.repository.js';
import { AgentRepository } from '../../agent/repositories/agent.repository.js';
import { LocationRepository } from '../../location/repositories/location.repository.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import type {
  AgentData,
  FamilleData,
  AttestationData,
} from '../types/attestation.types.js';
import type { UpdateAttestationUseCaseType } from '../types/attestation.use-case.types.js';
import { BackOfficeFrontOffice } from '../types/attestation.types.js';
import { CodeFamille } from '../../beneficiary/types/idp.types.js';
import { env } from '../../../common/settings/env.validator.js';
import { NotificationService } from '../../notification/notification.service.js';
import { etatAttestation } from '../domain/etat-attestation.js';
import { changerPrestation } from '../domain/prestation-attestation.js';
import { verifierVersion } from '../../../common/concurrence/version.js';

/** Modification d'une attestation et régénération de son PDF. */
@Injectable()
export class UpdateAttestationUseCase {
  constructor(
    private readonly prisma: PrismaService,
    private readonly attestationRepository: AttestationRepository,
    private readonly attestationService: AttestationPdfService,
    private readonly beneficiaryRepository: BeneficiaryRepository,
    private readonly providerRepository: ProviderRepository,
    private readonly agentRepository: AgentRepository,
    private readonly structureRepository: StructureOrganisationnelleRepository,
    private readonly lieuRepository: LocationRepository,
    private readonly notifications: NotificationService,
  ) {}

  /**
   * Met à jour l'attestation et enregistre la notification `ATTESTATION_MODIFIEE` dans
   * une transaction, puis génère le nouveau PDF et enregistre son chemin. L'ancien
   * PDF est supprimé après succès ; le nouveau l'est si l'enregistrement échoue.
   * La référence garde l'année d'origine.
   *
   * @param attestationId - Identifiant de l'attestation.
   * @param dto - Champs à modifier.
   * @throws RecordNotFoundError si l'attestation ou une donnée liée n'existe pas.
   * @throws PreconditionFailedException (412) si `version` ne correspond plus.
   * @throws TransitionAttestationInterditeError (409) si l'attestation est déjà décidée.
   * @throws BadRequestException (400) si le prestataire ne couvre pas la prestation.
   * @throws UnprocessableEntityException si l'agent actif n'a pas de fonction ou de structure.
   */
  async execute(
    attestationId: number,
    dto: UpdateAttestationUseCaseType,
    version?: Date,
  ): Promise<void> {
    const { attestationData, oldPath } = await this.prisma.$transaction(
      async (tx) => {
        await verifierVersion(tx, '"pec"."attestations"', 'id', attestationId, version);
        const oldAttestation = await this.attestationRepository.findById(
          attestationId,
          tx,
        );
        etatAttestation(oldAttestation.statut).verifierModifiable();
        const provider = await this.providerRepository.findById(
          dto.prestataireID ?? oldAttestation.prestataireID,
          tx,
        );
        const { prestationID, ...champs } = dto;
        const prestation = changerPrestation(oldAttestation, provider, prestationID);
        await this.attestationRepository.assertPasDeDoublon(
          {
            idpBeneficiaire: dto.idpBeneficiaire ?? oldAttestation.idpBeneficiaire,
            prestataireID: provider.id,
            datePEC: new Date(dto.datePEC ?? oldAttestation.datePEC),
            ...(prestation ?? {
              prestationID: oldAttestation.prestationID,
              naturePrestation: oldAttestation.naturePrestation,
            }),
          },
          tx,
          attestationId,
        );
        const updated = await this.attestationRepository.updateById(
          attestationId,
          { ...champs, ...prestation },
          tx,
        );

        const beneficiary = await this.beneficiaryRepository.findByIdp(
          updated.idpBeneficiaire,
          tx,
        );
        const location = await this.lieuRepository.findById(
          provider.lieuID,
          tx,
        );
        const agentObject =
          await this.agentRepository.findByMatriculeWithPersonne(
            beneficiary.matricule,
            tx,
          );

        const famille: FamilleData | null =
          beneficiary.codeFamille === 'AGENT'
            ? null
            : {
                sexe: beneficiary.sexe,
                nom: beneficiary.nom,
                prenom: beneficiary.prenom,
                dateNaissance: beneficiary.dateNaissance,
              };

        const baseAgentData = {
          sexe: agentObject.sexe,
          nom: agentObject.nom,
          prenom: agentObject.prenom,
          matricule: agentObject.agent.matricule,
          statusPEC: agentObject.agent.statutPEC,
          acte: updated.naturePrestation,
          service_prestataire: updated.servicePrestataire,
          nomEtablissement: provider.nom,
          localite: location.nom,
        };

        let agentData: AgentData;

        if (
          agentObject.agent.agentType === 'AGENT_ACTIF' &&
          agentObject.agent.fonction &&
          agentObject.agent.structureID
        ) {
          const structure = await this.structureRepository.findById(
            agentObject.agent.structureID,
            tx,
          );
          agentData = {
            ...baseAgentData,
            backofficefrontoffice: structure.nomDirection
              ? BackOfficeFrontOffice.DIRECTION
              : BackOfficeFrontOffice.AGENCE,
            nomFonction: agentObject.agent.fonction,
            nomDirection: structure.nomDirection,
            nomAgence: structure.nomAgence,
          };
        } else if (agentObject.agent.agentType === 'AGENT_RETRAITE') {
          agentData = {
            ...baseAgentData,
            backofficefrontoffice: BackOfficeFrontOffice.RETRAITE,
            nomFonction: null,
            nomDirection: null,
            nomAgence: null,
          };
        } else {
          // On évite de supprimer l'ancien PDF si le nouveau ne peut pas être généré.
          throw new UnprocessableEntityException(
            'Impossible de générer la prise en charge : l’agent en activité n’a ni fonction ni structure.',
          );
        }

        const attestationData: AttestationData = {
          // On garde l'année de création pour que la référence reste stable.
          reference: `${oldAttestation.datePEC.getFullYear()} - ${attestationId}`,
          image:
            beneficiary.carteProfessionnellePath ??
            beneficiary.carteSocialePath,
          codeFamille: CodeFamille[beneficiary.codeFamille],
          famille,
          agent: agentData,
          idp: beneficiary.idp,
          // La date de prise en charge reste inchangée quand d'autres champs sont modifiés.
          datePEC: updated.datePEC,
        };

        await this.notifications.enregistrer(
          {
            type: 'ATTESTATION_MODIFIEE',
            ressourceId: String(attestationId),
            libelle: `${attestationData.reference} · ${beneficiary.nom} ${beneficiary.prenom}`,
            payload: { champsModifies: Object.keys(dto) },
          },
          tx,
        );
        return { attestationData, oldPath: oldAttestation.attestationPath };
      },
      {
        maxWait: env.TRANSACTION_MAX_WAIT,
        timeout: env.TRANSACTION_TIMEOUT,
      },
    );

    const newPath =
      await this.attestationService.generateAndSave(attestationData);

    try {
      await this.attestationRepository.updateById(attestationId, {
        attestationPath: newPath,
      });
    } catch (error) {
      await this.attestationService.delete(newPath);
      throw error;
    }

    this.notifications.publier();

    if (oldPath && oldPath !== newPath) {
      await this.attestationService.delete(oldPath);
    }
  }
}
