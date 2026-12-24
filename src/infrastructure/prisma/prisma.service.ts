/* eslint-disable @typescript-eslint/no-explicit-any */
import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../generated/prisma/client.js';
import { env } from '../../common/settings/env.validator.js';
import { AuditContextService } from '../audit/audit-context.service.js';
import { createAuditExtension } from '../audit/audit.extension.js';
import {
  createJournalExtension,
  envelopperTransactions,
} from '../journalisation/journal.extension.js';
import {
  createSoftDeleteExtension,
  type SoftDeleteConfig,
} from './extension/soft-delete.extension.js';
import {
  GRAPHE_SUPPRESSION,
  REFERENCES_PARENTES,
} from '../../modules/suppression/domain/graphe-suppression.js';

export const SOFT_DELETE_CONFIG: SoftDeleteConfig = {
  models: [
    'Personne',
    'Agent',
    'CategorieAgent',
    'Direction',
    'Service',
    'FamilleAgent',
    'Conjoint',
    'Enfant',
    'StructureOrganisationnelle',
    'Agence',
    'Attestation',
    'Beneficiaire',
    'Prestataire',
    'Prestation',
    'Lieu',
    'CategoriePrestataire',
  ],
  operations: ['find', 'create', 'update', 'delete'],
  cles: Object.fromEntries(
    Object.entries(GRAPHE_SUPPRESSION).map(([modele, def]) => [modele, def.cle]),
  ),
  parents: REFERENCES_PARENTES,
};

/**
 * Installe sur place les extensions de l'application sur un client Prisma :
 * contexte du journal (set_config lu par le trigger PostgreSQL du journal),
 * champs d'audit (createdBy/updatedBy), puis suppression logique. L'audit et le
 * journal passent en premier pour couvrir aussi les changements de statut.
 * Exportée pour que les tests appliquent le même câblage à un autre adaptateur.
 */
export function installerExtensions<T extends PrismaClient>(
  client: T,
  audit: Pick<AuditContextService, 'getActorId' | 'contexteJournal'>,
): T {
  const contexteJournal = () => audit.contexteJournal();
  // Référence native, capturée avant l'enveloppe de $transaction ci-dessous.
  const transactionNative = client.$transaction.bind(client);

  const journalise = createJournalExtension(
    client,
    contexteJournal,
    (requetes) => transactionNative(requetes),
  );
  const audited = createAuditExtension(journalise, () => audit.getActorId());
  const extended = createSoftDeleteExtension(audited, SOFT_DELETE_CONFIG);
  Object.assign(client, extended);

  // Les transactions applicatives transmettent aussi le contexte du journal.
  (client as any).$transaction = envelopperTransactions(
    (client as any).$transaction.bind(client),
    client,
    contexteJournal,
  );
  return client;
}

/** Client Prisma de l'application, avec les extensions de journal, d'audit et de suppression logique. */
@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  /** Crée le client Prisma avec l'adaptateur PostgreSQL et les extensions. */
  constructor(audit: AuditContextService) {
    const adapter = new PrismaPg({ connectionString: env.DATABASE_URL });
    super({ adapter });
    installerExtensions(this as PrismaClient, audit);
  }

  /** Ouvre la connexion à la base à l'initialisation du module. */
  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  /** Ferme la connexion à la base à l'arrêt du module. */
  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
