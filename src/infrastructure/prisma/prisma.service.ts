/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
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
import { createNotificationExtension } from '../../modules/notification/notification.extension.js';
import {
  NotificationContextService,
  type EcritureCapturee,
} from '../../modules/notification/notification-context.service.js';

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
 * Installs the application extensions on a Prisma client, in place:
 * journal context (set_config read by the PostgreSQL journal trigger), audit
 * stamping (createdBy/updatedBy), then soft-delete hooks. Audit and journal
 * are applied first so that soft-delete status changes are covered too.
 * The notification capture wraps everything, so it sees the operation the
 * application asked for (a `delete` before soft-delete rewrites it).
 * Exported so tests can apply the same wiring to another driver adapter.
 */
export function installerExtensions<T extends PrismaClient>(
  client: T,
  audit: Pick<AuditContextService, 'getActorId' | 'contexteJournal'>,
  capturer?: (ecriture: EcritureCapturee) => void,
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
  const softDelete = createSoftDeleteExtension(audited, SOFT_DELETE_CONFIG);
  const extended =
    capturer === undefined
      ? softDelete
      : createNotificationExtension(
          softDelete as unknown as PrismaClient,
          capturer,
          SOFT_DELETE_CONFIG.cles,
        );
  Object.assign(client, extended);

  // Les transactions applicatives transmettent aussi le contexte du journal.
  (client as any).$transaction = envelopperTransactions(
    (client as any).$transaction.bind(client),
    client,
    contexteJournal,
  );
  return client;
}

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  /** Creates the Prisma client with the PostgreSQL adapter and extensions. */
  constructor(
    audit: AuditContextService,
    @Optional() notifications?: NotificationContextService,
  ) {
    const adapter = new PrismaPg({ connectionString: env.DATABASE_URL });
    super({ adapter });
    installerExtensions(
      this as PrismaClient,
      audit,
      notifications === undefined ? undefined : (e) => notifications.capturer(e),
    );
  }

  /** Opens the database connection when Nest initializes the module. */
  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  /** Closes the database connection during Nest module shutdown. */
  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
