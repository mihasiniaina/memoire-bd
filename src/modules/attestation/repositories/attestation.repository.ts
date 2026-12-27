import { ConflictException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import type { DbClient } from '../../../infrastructure/prisma/db-client.type.js';
import {
  BENEFICIARY_INCLUDE,
  toReadBeneficiary,
} from '../../beneficiary/utils/beneficiary.mapper.js';
import {
  StatutAttestation,
  type CreateAttestation,
  type DecisionAttestation,
  type ReadAttestation,
  type RefusAttestation,
  type UpdatePartialAttestation,
} from '../types/attestation.types.js';
import { HandlePrismaErrors } from '../../../common/decorators/handle-prisma-errors.decorator.js';
import { omitNullish } from '../../../common/utils/omit-nullish.js';
import { versionDe } from '../../../common/concurrence/version.js';
import { env } from '../../../common/settings/env.validator.js';
import { calculerExpiration } from '../domain/validite.js';

const ATTESTATION_INCLUDE = {
  beneficiaire: { include: BENEFICIARY_INCLUDE },
  motifRefus: { select: { libelle: true } },
} satisfies Prisma.AttestationInclude;

type AttestationWithBeneficiary = Prisma.AttestationGetPayload<{
  include: typeof ATTESTATION_INCLUDE;
}>;

/**
 * Accès aux données de la table `attestation`, chargée avec son bénéficiaire et ses
 * relations. Le paramètre `tx` optionnel permet d'exécuter chaque méthode dans une
 * transaction en cours. Les erreurs Prisma sont traduites par `@HandlePrismaErrors`
 * (ex. `RecordNotFoundError` pour les méthodes `findFirstOrThrow` et `update`).
 */
@Injectable()
@HandlePrismaErrors({ exclude: ['toReadAttestation'] })
export class AttestationRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Client de la transaction si fourni, sinon le client Prisma. */
  private client(tx?: DbClient): DbClient {
    return tx ?? this.prisma;
  }

  /** Convertit une attestation et son bénéficiaire vers le contrat de lecture. */
  private toReadAttestation(
    attestation: AttestationWithBeneficiary,
  ): ReadAttestation {
    return {
      id: attestation.id,
      attestationPath: attestation.attestationPath,
      dateValidation: attestation.dateValidation,
      dateExpiration: attestation.dateExpiration,
      dateUtilisation: attestation.dateUtilisation,
      dateRefus: attestation.dateRefus,
      motifRefus: attestation.motifRefus?.libelle ?? null,
      explicationRefus: attestation.explicationRefus,
      naturePrestation: attestation.naturePrestation,
      prestationID: attestation.prestationID,
      servicePrestataire: attestation.servicePrestataire,
      statut: StatutAttestation[attestation.statut],
      prestataireID: attestation.prestataireID,
      idpBeneficiaire: attestation.idpBeneficiaire,
      datePEC: attestation.datePEC,
      createdAt: attestation.createdAt,
      version: versionDe(attestation.updatedAt),
      attestationStatut: attestation.statut,
      beneficiary: toReadBeneficiary(attestation.beneficiaire),
    };
  }

  /**
   * Refuse une PEC identique à une PEC non refusée : même bénéficiaire, même
   * prestataire, même jour et même prestation (même lien, ou même nom sans tenir
   * compte de la casse : la prestation a pu être renommée entre-temps).
   * L'index unique `attestations_doublon_uniq` protège en plus contre les envois
   * simultanés.
   *
   * @param exclureId - Attestation en cours de modification, à ignorer.
   * @throws ConflictException si une telle PEC existe déjà.
   */
  async assertPasDeDoublon(
    pec: {
      idpBeneficiaire: string;
      prestataireID: number;
      datePEC: Date;
      prestationID: number | null;
      naturePrestation: string;
    },
    tx?: DbClient,
    exclureId?: number,
  ): Promise<void> {
    const debut = new Date(pec.datePEC);
    debut.setUTCHours(0, 0, 0, 0);
    const fin = new Date(debut);
    fin.setUTCDate(fin.getUTCDate() + 1);

    const doublon = await this.client(tx).attestation.findFirst({
      where: {
        idpBeneficiaire: pec.idpBeneficiaire,
        prestataireID: pec.prestataireID,
        OR: [
          { naturePrestation: { equals: pec.naturePrestation.trim(), mode: 'insensitive' } },
          ...(pec.prestationID === null ? [] : [{ prestationID: pec.prestationID }]),
        ],
        datePEC: { gte: debut, lt: fin },
        statut: { not: StatutAttestation.REFUSEE },
        ...(exclureId === undefined ? {} : { id: { not: exclureId } }),
      },
      select: { id: true, datePEC: true },
    });
    if (doublon) throw doublonAttestation(doublon);
  }

  /** Crée l'attestation (au statut par défaut de la base). */
  async create(
    attestation: CreateAttestation,
    tx?: DbClient,
  ): Promise<ReadAttestation> {
    const created = await this.client(tx).attestation.create({
      data: {
        attestationPath: attestation.attestationPath,
        prestationID: attestation.prestationID,
        naturePrestation: attestation.naturePrestation,
        servicePrestataire: attestation.servicePrestataire ?? null,
        prestataireID: attestation.prestataireID,
        idpBeneficiaire: attestation.idpBeneficiaire,
        datePEC: attestation.datePEC,
      },
      include: ATTESTATION_INCLUDE,
    });
    return this.toReadAttestation(created);
  }

  /** Renvoie l'attestation par identifiant. */
  async findById(id: number, tx?: DbClient): Promise<ReadAttestation> {
    const attestation = await this.client(tx).attestation.findFirstOrThrow({
      where: { id },
      include: ATTESTATION_INCLUDE,
    });
    return this.toReadAttestation(attestation);
  }

  /** Met à jour les champs renseignés (les valeurs null ou undefined sont ignorées). */
  async updateById(
    id: number,
    attestation: UpdatePartialAttestation,
    tx?: DbClient,
  ): Promise<ReadAttestation> {
    const updated = await this.client(tx).attestation.update({
      where: { id },
      data: {
        ...omitNullish({
          attestationPath: attestation.attestationPath,
          prestationID: attestation.prestationID,
          naturePrestation: attestation.naturePrestation,
          prestataireID: attestation.prestataireID,
          idpBeneficiaire: attestation.idpBeneficiaire,
          datePEC: attestation.datePEC,
        }),
        // Seul champ effaçable : absent, il ne change pas ; `null` ou vide, il est effacé.
        ...(attestation.servicePrestataire !== undefined && {
          servicePrestataire: attestation.servicePrestataire?.trim() || null,
        }),
      },
      include: ATTESTATION_INCLUDE,
    });
    return this.toReadAttestation(updated);
  }

  /**
   * Applique une transition de statut, uniquement si l'attestation est encore au
   * statut `depuis`. La condition est évaluée par la base dans le même UPDATE :
   * deux décisions simultanées ne peuvent pas réussir toutes les deux.
   * Une validation fixe sa date et l'expiration ; un refus fixe sa date et
   * son motif, et détache le PDF (à supprimer du disque par l'appelant).
   *
   * @param refus - Motif du refus, obligatoire quand `vers` est `REFUSEE`.
   * @returns L'attestation mise à jour, ou `null` si son statut a changé entre-temps.
   */
  async transitionStatus(
    id: number,
    depuis: StatutAttestation,
    vers: DecisionAttestation,
    tx?: DbClient,
    refus?: RefusAttestation,
  ): Promise<ReadAttestation | null> {
    const maintenant = new Date();
    const { count } = await this.client(tx).attestation.updateMany({
      where: { id, statut: depuis },
      data:
        vers === StatutAttestation.VALIDEE
          ? {
              statut: vers,
              dateValidation: maintenant,
              dateExpiration: calculerExpiration(maintenant, env.PEC_VALIDITE_JOURS),
            }
          : {
              statut: vers,
              dateValidation: null,
              dateRefus: maintenant,
              motifRefusID: refus?.motifRefusID,
              explicationRefus: refus?.explication,
              attestationPath: null,
            },
    });
    if (count === 0) return null;
    return this.findById(id, tx);
  }

  /**
   * Enregistre le jour d'utilisation, uniquement si l'attestation est encore
   * validée et non utilisée. La condition est évaluée dans le même UPDATE :
   * deux utilisations simultanées ne peuvent pas réussir toutes les deux.
   *
   * @returns L'attestation mise à jour, ou `null` si la condition n'est plus remplie.
   */
  async marquerUtilisee(
    id: number,
    dateUtilisation: Date,
    tx?: DbClient,
  ): Promise<ReadAttestation | null> {
    const { count } = await this.client(tx).attestation.updateMany({
      where: { id, statut: StatutAttestation.VALIDEE, dateUtilisation: null },
      data: { dateUtilisation },
    });
    if (count === 0) return null;
    return this.findById(id, tx);
  }

  /**
   * Supprime l'attestation.
   *
   * @returns Le chemin de son PDF, à supprimer du disque par l'appelant.
   */
  async delete(id: number, tx?: DbClient): Promise<string | null> {
    const pathAttestation = await this.client(tx).attestation.findFirstOrThrow({
      where: {
        id,
      },
    });
    await this.client(tx).attestation.delete({ where: { id } });
    return pathAttestation.attestationPath;
  }

  /** Liste les attestations, les plus récentes d'abord. */
  async findAll(tx?: DbClient): Promise<ReadAttestation[]> {
    const attestations = await this.client(tx).attestation.findMany({
      orderBy: { createdAt: 'desc' },
      include: ATTESTATION_INCLUDE,
    });
    return this.avecLibelles(attestations.map((a) => this.toReadAttestation(a)), tx);
  }

  /** Liste les attestations du bénéficiaire, sans tri. */
  async findByBeneficiaryIdp(
    beneficiaryIdp: string,
    tx?: DbClient,
  ): Promise<ReadAttestation[]> {
    const attestations = await this.client(tx).attestation.findMany({
      where: { idpBeneficiaire: beneficiaryIdp },
      include: ATTESTATION_INCLUDE,
    });
    return this.avecLibelles(
      attestations.map((attestation) => this.toReadAttestation(attestation)),
      tx,
    );
  }

  /**
   * Ajoute à chaque attestation ses libellés d'affichage (P4), en deux requêtes
   * pour toute la liste : prestataires avec leur lieu, agents avec leur personne,
   * leur service (et sa direction) et leur structure.
   */
  private async avecLibelles(
    attestations: ReadAttestation[],
    tx?: DbClient,
  ): Promise<ReadAttestation[]> {
    if (attestations.length === 0) return attestations;
    const client = this.client(tx);
    const [prestataires, agents] = await Promise.all([
      client.prestataire.findMany({
        where: { id: { in: [...new Set(attestations.map((a) => a.prestataireID))] } },
        select: { id: true, nom: true, lieu: { select: { nom: true } } },
      }),
      client.agent.findMany({
        where: { matricule: { in: [...new Set(attestations.map((a) => a.beneficiary.matricule))] } },
        select: {
          matricule: true,
          statutPEC: true,
          observationMatricule: true,
          agentType: true,
          personne: { select: { nom: true, prenom: true } },
          service: { select: { direction: { select: { nom: true } } } },
          structureOrganisationnelle: { select: { structureOrganisationnelleType: true } },
        },
      }),
    ]);
    const prestataireParId = new Map(prestataires.map((p) => [p.id, p]));
    const agentParMatricule = new Map(agents.map((a) => [a.matricule, a]));

    return attestations.map((attestation) => {
      const prestataire = prestataireParId.get(attestation.prestataireID);
      const agent = agentParMatricule.get(attestation.beneficiary.matricule);
      return {
        ...attestation,
        libelles: {
          prestataire: prestataire?.nom ?? null,
          lieu: prestataire?.lieu.nom ?? null,
          agent: agent
            ? {
                nom: agent.personne.nom,
                prenom: agent.personne.prenom,
                statutPEC: agent.statutPEC,
                observationMatricule: agent.observationMatricule,
              }
            : null,
          affectation: !agent
            ? null
            : agent.agentType === 'AGENT_RETRAITE'
              ? 'Retraité'
              : (agent.service?.direction.nom ??
                (agent.structureOrganisationnelle?.structureOrganisationnelleType === 'AGENCE'
                  ? 'Agence'
                  : null)),
        },
      };
    });
  }
}

/** Erreur 409 commune au contrôle applicatif et à l'index unique. */
export function doublonAttestation(existante?: { id: number; datePEC: Date }): ConflictException {
  const reference = existante
    ? ` (${existante.datePEC.getFullYear()} - ${existante.id})`
    : '';
  return new ConflictException(
    `Une prise en charge identique existe déjà${reference} : même bénéficiaire, même prestataire, même date et même prestation.`,
  );
}
