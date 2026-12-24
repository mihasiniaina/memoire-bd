import { Injectable } from '@nestjs/common';
import { env } from '../../../common/settings/env.validator.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { BeneficiaryRepository } from '../../beneficiary/repositories/beneficiary.repository.js';
import { ProviderRepository } from '../../provider/repositories/provider.repository.js';
import { StructureOrganisationnelleRepository } from '../../organizational-structure/repositories/structure-orga.repository.js';
import { AgentRepository } from '../../agent/repositories/agent.repository.js';
import { LocationRepository } from '../../location/repositories/location.repository.js';
import type {
  AttestationData,
  FamilleData,
  AgentData,
} from '../types/attestation.types.js';
import {
  BackOfficeFrontOffice,
  type CreateAttestation,
} from '../types/attestation.types.js';
import type { CreateAttestationUseCaseType } from '../types/attestation.use-case.types.js';
import { AttestationPdfService } from '../services/attesatation-pdf.service.js';
import { CodeFamille } from '../../beneficiary/types/idp.types.js';
import {
  AttestationRepository,
  doublonAttestation,
} from '../repositories/attestation.repository.js';
import { choisirPrestation } from '../domain/prestation-attestation.js';
import { UniqueConstraintError } from '../../../common/errors/database.errors.js';
import { NotificationService } from '../../notification/notification.service.js';

/** Création d'une attestation de prise en charge. */
@Injectable()
export class SaveAttestationUseCase {
  constructor(
    private readonly prisma: PrismaService,
    private readonly beneficiaryRepository: BeneficiaryRepository,
    private readonly providerRepository: ProviderRepository,
    private readonly agentRepository: AgentRepository,
    private readonly structureRepository: StructureOrganisationnelleRepository,
    private readonly lieuRepository: LocationRepository,
    private readonly attestationService: AttestationPdfService,
    private readonly attestationRepository: AttestationRepository,
    private readonly notifications: NotificationService,
  ) {}

  /**
   * Dans une transaction : charge le bénéficiaire, le prestataire et l'agent, crée
   * l'attestation, enregistre la notification `ATTESTATION_DEMANDEE`, génère le PDF
   * et enregistre son chemin. Si la transaction échoue, le PDF généré est supprimé.
   * L'attestation n'est créée que pour un agent retraité, ou pour un agent actif qui a
   * une fonction et une structure.
   *
   * @param input - IDP du bénéficiaire, prestataire, prestation et date de prise en charge.
   * @throws RecordNotFoundError si le bénéficiaire, le prestataire, le lieu ou l'agent n'existe pas.
   * @throws BadRequestException (400) si le prestataire ne couvre pas la prestation.
   */
  async execute(input: CreateAttestationUseCaseType): Promise<number> {
    let attestationPath: string | null = null;
    let idCree: number | undefined;
    const actualYear = new Date().getFullYear();

    await this.prisma
      .$transaction(
        async (tx) => {
          const beneficiary = await this.beneficiaryRepository.findByIdp(
            input.idpBeneficiaire,
            tx,
          );
          const provider = await this.providerRepository.findById(
            input.prestataireID,
            tx,
          );
          const prestation = choisirPrestation(provider, input.prestationID);
          await this.attestationRepository.assertPasDeDoublon(
            {
              idpBeneficiaire: beneficiary.idp,
              prestataireID: provider.id,
              datePEC: new Date(input.datePEC),
              ...prestation,
            },
            tx,
          );
          const nomLocation = (
            await this.lieuRepository.findById(provider.lieuID, tx)
          ).nom;
          const agentObject =
            await this.agentRepository.findByMatriculeWithPersonne(
              beneficiary.matricule,
              tx,
            );
          const familleData: FamilleData | null =
            beneficiary.codeFamille == 'AGENT'
              ? null
              : {
                  sexe: beneficiary.sexe,
                  nom: beneficiary.nom,
                  prenom: beneficiary.prenom,
                  dateNaissance: beneficiary.dateNaissance,
                };
          if (
            agentObject.agent.agentType == 'AGENT_ACTIF' &&
            agentObject.agent.fonction &&
            agentObject.agent.structureID
          ) {
            const structureObject = await this.structureRepository.findById(
              agentObject.agent.structureID,
              tx,
            );
            const nomAgence = structureObject.nomAgence;
            const nomDirection = structureObject.nomDirection;

            const nomFonction = agentObject.agent.fonction;
            const agentData: AgentData = {
              sexe: agentObject.sexe,
              nom: agentObject.nom,
              prenom: agentObject.prenom,
              matricule: agentObject.agent.matricule,
              statusPEC: agentObject.agent.statutPEC,
              backofficefrontoffice: nomDirection
                ? BackOfficeFrontOffice['DIRECTION']
                : BackOfficeFrontOffice['AGENCE'],
              nomFonction,
              nomDirection,
              nomAgence,
              acte: prestation.naturePrestation,
              service_prestataire: input.servicePrestataire,
              nomEtablissement: provider.nom,
              localite: nomLocation,
            };
            const newAttestation = await this.attestationRepository.create(
              {
                attestationPath: null,
                ...prestation,
                servicePrestataire: input.servicePrestataire,
                idpBeneficiaire: beneficiary.idp,
                prestataireID: provider.id,
                datePEC: new Date(input.datePEC),
              },
              tx,
            );
            idCree = newAttestation.id;
            const attestatonRef = `${actualYear} - ${newAttestation.id}`;
            await this.notifications.enregistrer(
              {
                type: 'ATTESTATION_DEMANDEE',
                ressourceId: String(newAttestation.id),
                libelle: `${attestatonRef} · ${beneficiary.nom} ${beneficiary.prenom}`,
              },
              tx,
            );
            const attestionData: AttestationData = {
              reference: attestatonRef,
              image:
                beneficiary.carteProfessionnellePath ??
                beneficiary.carteSocialePath,
              codeFamille: CodeFamille[beneficiary.codeFamille],
              famille: familleData ?? null,
              agent: agentData,
              idp: beneficiary.idp,
              datePEC: newAttestation.datePEC,
            };
            attestationPath =
              await this.attestationService.generateAndSave(attestionData);
            await this.attestationRepository.updateById(
              newAttestation.id,
              { attestationPath },
              tx,
            );
          } else if (agentObject.agent.agentType === 'AGENT_RETRAITE') {
            const agentData: AgentData = {
              sexe: agentObject.sexe,
              nom: agentObject.nom,
              prenom: agentObject.prenom,
              matricule: agentObject.agent.matricule,
              statusPEC: agentObject.agent.statutPEC,
              backofficefrontoffice: BackOfficeFrontOffice['RETRAITE'],
              nomFonction: null,
              nomDirection: null,
              nomAgence: null,
              acte: prestation.naturePrestation,
              service_prestataire: input.servicePrestataire,
              nomEtablissement: provider.nom,
              localite: nomLocation,
            };
            const newAttestation = await this.attestationRepository.create(
              {
                attestationPath: null,
                ...prestation,
                servicePrestataire: input.servicePrestataire,
                idpBeneficiaire: beneficiary.idp,
                prestataireID: provider.id,
                datePEC: new Date(input.datePEC),
              },
              tx,
            );
            idCree = newAttestation.id;
            const attestatonRef = `${actualYear} - ${newAttestation.id}`;
            await this.notifications.enregistrer(
              {
                type: 'ATTESTATION_DEMANDEE',
                ressourceId: String(newAttestation.id),
                libelle: `${attestatonRef} · ${beneficiary.nom} ${beneficiary.prenom}`,
              },
              tx,
            );
            const attestionData: AttestationData = {
              reference: attestatonRef,
              image:
                beneficiary.carteProfessionnellePath ??
                beneficiary.carteSocialePath,
              codeFamille: CodeFamille[beneficiary.codeFamille],
              famille: familleData ?? null,
              agent: agentData,
              idp: beneficiary.idp,
              datePEC: newAttestation.datePEC,
            };
            attestationPath =
              await this.attestationService.generateAndSave(attestionData);
            await this.attestationRepository.updateById(
              newAttestation.id,
              { attestationPath },
              tx,
            );
          }
        },
        { timeout: env.TRANSACTION_TIMEOUT, maxWait: env.TRANSACTION_MAX_WAIT },
      )
      .catch(async (error: unknown) => {
        if (attestationPath != null) {
          await this.attestationService
            .delete(attestationPath)
            .catch(() => undefined);
        }
        // Deux créations simultanées : l'index unique tranche.
        if (error instanceof UniqueConstraintError) throw doublonAttestation();
        throw error;
      });
    this.notifications.publier();
    if (idCree === undefined) {
      throw new Error('Attestation non créée : type d’agent inattendu.');
    }
    return idCree;
  }
}
