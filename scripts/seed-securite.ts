import 'dotenv/config';
import { ClsServiceManager } from 'nestjs-cls';
import { AuditContextService } from '../src/infrastructure/audit/audit-context.service.js';
import { EventPublisher } from '../src/infrastructure/messaging/event-publisher.js';
import { NotificationRelaisService } from '../src/modules/notification/notification-relais.service.js';
import { NotificationService } from '../src/modules/notification/notification.service.js';
import { StatutInvitation } from '../src/generated/prisma/enums.js';
import { PrismaService } from '../src/infrastructure/prisma/prisma.service.js';
import { KeycloakAdminService } from '../src/modules/auth/keycloak/keycloak-admin.service.js';
import { separerNom } from '../src/modules/auth/keycloak/nom-keycloak.js';
import { InvitationsService } from '../src/modules/securite/invitations/invitations.service.js';
import { designerPrincipal } from '../src/modules/securite/authorization/super-admin.js';
import {
  CATALOGUE_PERMISSIONS,
  ROLE_ADMIN,
} from '../src/modules/securite/permissions/permission-catalog.js';

function lireVariable(nom: string): string | undefined {
  const valeur = process.env[nom]?.trim();
  return valeur === undefined || valeur.length === 0 ? undefined : valeur;
}

async function synchroniserCatalogue(prisma: PrismaService): Promise<number> {
  const codesCatalogue = CATALOGUE_PERMISSIONS.map(({ code }) => code);
  await prisma.$transaction(async (transaction) => {
    const existants = new Set(
      (await transaction.permission.findMany({ select: { code: true } })).map(
        ({ code }) => code,
      ),
    );

    for (const { heriteDe: _heriteDe, ...permission } of CATALOGUE_PERMISSIONS) {
      await transaction.permission.upsert({
        where: { code: permission.code },
        create: { ...permission },
        update: {
          nom: permission.nom,
          description: permission.description,
          module: permission.module,
        },
      });
    }

    // Un code nouveau reprend les droits des anciens codes qu'il remplace,
    // une seule fois : à sa création.
    for (const permission of CATALOGUE_PERMISSIONS) {
      if (existants.has(permission.code) || !permission.heriteDe?.length) continue;
      const [cible, roles] = await Promise.all([
        transaction.permission.findUniqueOrThrow({
          where: { code: permission.code },
          select: { id: true },
        }),
        transaction.rolePermission.findMany({
          where: { permission: { code: { in: [...permission.heriteDe] } } },
          select: { roleId: true },
          distinct: ['roleId'],
        }),
      ]);
      await transaction.rolePermission.createMany({
        data: roles.map(({ roleId }) => ({ roleId, permissionId: cible.id })),
        skipDuplicates: true,
      });
    }

    // Les codes retirés du catalogue disparaissent (et leurs attributions,
    // par cascade).
    await transaction.permission.deleteMany({
      where: { code: { notIn: codesCatalogue } },
    });

    const roleAdmin = await transaction.role.upsert({
      where: { code: ROLE_ADMIN.code },
      create: {
        code: ROLE_ADMIN.code,
        nom: ROLE_ADMIN.nom,
        description: ROLE_ADMIN.description,
        estSysteme: ROLE_ADMIN.estSysteme,
        actif: true,
      },
      update: {
        nom: ROLE_ADMIN.nom,
        description: ROLE_ADMIN.description,
        estSysteme: ROLE_ADMIN.estSysteme,
        actif: true,
      },
      select: { id: true },
    });

    const permissions = await transaction.permission.findMany({
      where: { code: { in: codesCatalogue } },
      select: { id: true },
    });
    await transaction.rolePermission.deleteMany({
      where: { roleId: roleAdmin.id, permissionId: { notIn: permissions.map(({ id }) => id) } },
    });
    await transaction.rolePermission.createMany({
      data: permissions.map(({ id }) => ({
        roleId: roleAdmin.id,
        permissionId: id,
      })),
      skipDuplicates: true,
    });
  });

  return CATALOGUE_PERMISSIONS.length;
}

async function bootstrapAdmin(
  prisma: PrismaService,
  keycloak: KeycloakAdminService,
  invitations: InvitationsService,
): Promise<void> {
  const email = lireVariable('SECURITE_ADMIN_EMAIL')?.toLowerCase();
  if (email === undefined) {
    console.log(
      'Aucun administrateur initialisé : définissez SECURITE_ADMIN_EMAIL pour en créer un.',
    );
    return;
  }

  const nom = lireVariable('SECURITE_ADMIN_NOM') ?? 'Administrateur';
  const motDePasse = lireVariable('SECURITE_ADMIN_PASSWORD');
  if (motDePasse !== undefined && motDePasse.length < 8) {
    throw new Error(
      'SECURITE_ADMIN_PASSWORD doit contenir au moins 8 caractères.',
    );
  }

  const roleAdmin = await prisma.role.findUniqueOrThrow({
    where: { code: ROLE_ADMIN.code },
    select: { id: true },
  });

  const identite = await keycloak.creerUtilisateur({
    email,
    nom,
    emailVerifie: motDePasse !== undefined,
    ...(motDePasse === undefined ? {} : { motDePasse }),
  });
  if (motDePasse !== undefined) {
    await keycloak.definirMotDePasse(identite.utilisateur.id, motDePasse);
    await keycloak.mettreAJourUtilisateur(identite.utilisateur.id, {
      enabled: true,
      emailVerified: true,
      // Un nom de famille déjà saisi par la personne est gardé.
      ...(identite.utilisateur.lastName ? { firstName: nom } : separerNom(nom)),
    });
  }

  let utilisateur = await prisma.utilisateur.findUnique({
    where: { email },
    select: { id: true, keycloakId: true },
  });
  if (utilisateur === null) {
    utilisateur = await prisma.utilisateur.create({
      data: {
        keycloakId: identite.utilisateur.id,
        nom,
        email,
        actif: true,
        roles: { create: [{ roleId: roleAdmin.id }] },
      },
      select: { id: true, keycloakId: true },
    });
    console.log(`Administrateur local créé (id ${utilisateur.id}).`);
  } else {
    if (
      utilisateur.keycloakId !== null &&
      utilisateur.keycloakId !== identite.utilisateur.id
    ) {
      throw new Error(
        `L’utilisateur ${email} est déjà lié à une autre identité Keycloak.`,
      );
    }
    await prisma.utilisateur.update({
      where: { id: utilisateur.id },
      data: {
        keycloakId: identite.utilisateur.id,
        nom,
        actif: true,
      },
    });
    await prisma.utilisateurRole.upsert({
      where: {
        utilisateurId_roleId: {
          utilisateurId: utilisateur.id,
          roleId: roleAdmin.id,
        },
      },
      create: { utilisateurId: utilisateur.id, roleId: roleAdmin.id },
      update: {},
    });
    console.log(`Administrateur existant mis à jour (id ${utilisateur.id}).`);
  }

  await designerSuperAdminPrincipal(prisma, utilisateur.id);

  if (motDePasse !== undefined) {
    console.log(
      'Mot de passe administrateur défini dans Keycloak (aucun mot de passe stocké en base).',
    );
    return;
  }

  const invitationExistante = await prisma.invitation.findFirst({
    where: {
      email,
      statut: {
        in: [
          StatutInvitation.EN_ATTENTE,
          StatutInvitation.ENVOYEE,
          StatutInvitation.EXPIREE,
          StatutInvitation.ECHEC,
        ],
      },
    },
    orderBy: { id: 'desc' },
    select: { id: true, statut: true },
  });
  if (invitationExistante !== null) {
    if (
      invitationExistante.statut === StatutInvitation.EN_ATTENTE ||
      invitationExistante.statut === StatutInvitation.ENVOYEE
    ) {
      console.log(
        `Une invitation ${invitationExistante.statut.toLowerCase()} existe déjà pour ${email}.`,
      );
      return;
    }
    try {
      await invitations.renvoyer(invitationExistante.id);
      console.log(`Invitation administrateur renvoyée à ${email}.`);
    } catch (erreur: unknown) {
      console.warn(
        `Invitation administrateur en échec : ${
          erreur instanceof Error ? erreur.message : String(erreur)
        }`,
      );
    }
    return;
  }

  const invitation = await invitations.envoyer({
    utilisateurId: utilisateur.id,
    email,
    keycloakId: identite.utilisateur.id,
  });
  if (invitation.statut === StatutInvitation.ECHEC) {
    console.warn(
      `Invitation administrateur en échec : ${invitation.derniereErreur ?? 'erreur inconnue'}`,
    );
  } else {
    console.log(`Invitation administrateur envoyée à ${email}.`);
  }
}

/**
 * Le premier administrateur devient le super admin principal. S'il y en a déjà un
 * autre, il n'est remplacé qu'avec l'option `--reprendre-principal`.
 */
async function designerSuperAdminPrincipal(
  prisma: PrismaService,
  utilisateurId: number,
): Promise<void> {
  const resultat = await prisma.$transaction((tx) =>
    designerPrincipal(tx, utilisateurId, process.argv.includes('--reprendre-principal')),
  );
  console.log(
    {
      designe: 'Ce compte est maintenant le super admin principal.',
      deja_principal: 'Ce compte est déjà le super admin principal.',
      autre_principal:
        'Un autre compte est déjà super admin principal : rien n’a changé. S’il n’est plus joignable, relancez avec : npm run seed:securite -- --reprendre-principal',
    }[resultat],
  );
}

async function main(): Promise<void> {
  const audit = new AuditContextService(ClsServiceManager.getClsService());
  const prisma = new PrismaService(audit);
  const keycloak = new KeycloakAdminService();
  // Le seed ne publie rien sur RabbitMQ : les notifications restent dans
  // l'outbox, et le relais de l'API les publiera à son prochain passage.
  const publisherInactif = new (class extends EventPublisher {
    publier(): Promise<void> {
      return Promise.reject(new Error('Publication indisponible dans le seed.'));
    }
  })();
  const notifications = new NotificationService(
    prisma,
    new NotificationRelaisService(prisma, publisherInactif),
    audit,
  );
  const invitations = new InvitationsService(prisma, keycloak, notifications);

  await prisma.$connect();
  try {
    const nombre = await synchroniserCatalogue(prisma);
    console.log(
      `Catalogue synchronisé : ${nombre} permissions, rôle ${ROLE_ADMIN.code} complet.`,
    );
    await bootstrapAdmin(prisma, keycloak, invitations);
    if ((await prisma.utilisateur.count({ where: { superAdmin: 'PRINCIPAL' } })) === 0) {
      console.warn(
        'Aucun super admin principal : personne ne peut gérer les rôles et les droits. Définissez SECURITE_ADMIN_EMAIL puis relancez.',
      );
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((erreur: unknown) => {
  console.error(erreur);
  process.exitCode = 1;
});
