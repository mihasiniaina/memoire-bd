import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PrismaPGlite } from 'pglite-prisma-adapter';
import { PrismaClient } from '../../generated/prisma/client.js';
import type { PrismaService } from '../../infrastructure/prisma/prisma.service.js';
import { NotificationService } from '../notification/notification.service.js';
import { AuthorizationService } from '../securite/authorization/authorization.service.js';
import {
  designerPrincipal,
  PERMISSIONS_SUPER_ADMIN,
  type Acteur,
} from '../securite/authorization/super-admin.js';
import { GroupesService } from '../securite/groupes/groupes.service.js';
import { RolesService } from '../securite/roles/roles.service.js';
import { InvitationsService } from '../securite/invitations/invitations.service.js';
import { SuperAdminService } from './super-admin.service.js';
import { UtilisateurService } from './utilisateur.service.js';

const DOSSIER = join(process.cwd(), 'prisma', 'migrations');
const MIGRATION = '20261227090000_super_admin';

/** Comptes du test ; `ORDINAIRE` a des permissions sur les utilisateurs, sans titre. */
const PRINCIPAL: Acteur = { id: 101, superAdmin: 'PRINCIPAL' };
const SIMPLE: Acteur = { id: 102, superAdmin: 'SIMPLE' };
const ORDINAIRE: Acteur = { id: 103, superAdmin: null };
const AUTRE_SIMPLE = 104;
const AVEC_DROITS = 105;
const SANS_DROITS = 106;
const JAMAIS_CONNECTE = 107;
const DESACTIVE = 108;
const IDS = [101, 102, 103, 104, 105, 106, 107, 108];
const mail = (id: number) => `u${id}@test.mg`;

let db: PGlite;
let prisma: PrismaClient;
let utilisateurs: UtilisateurService;
let groupes: GroupesService;
let roles: RolesService;
let invitations: InvitationsService;
let titres: SuperAdminService;
let groupe: number;

/** Statut HTTP de l'action, ou 200. */
const statut = async (action: Promise<unknown>): Promise<number> => {
  try {
    await action;
    return 200;
  } catch (erreur) {
    const http = erreur as { getStatus?: () => number };
    if (!http.getStatus) throw erreur;
    return http.getStatus();
  }
};
const titre = async (id: number) =>
  (await prisma.utilisateur.findUniqueOrThrow({ where: { id } })).superAdmin;

beforeAll(async () => {
  db = new PGlite({ extensions: { btree_gist } });
  for (const migration of readdirSync(DOSSIER)
    .filter((nom) => !nom.endsWith('.toml'))
    .sort()) {
    if (migration === MIGRATION) {
      // Base existante, avant le titre de super admin.
      await db.exec(`
        INSERT INTO utilisateur.utilisateur (id, nom) VALUES (1, 'Accepté'), (2, 'Jamais venu');
        SELECT setval(pg_get_serial_sequence('utilisateur.utilisateur', 'id'), 1000);
        INSERT INTO securite.invitations (email, statut, expire_le, acceptee_le, utilisateur_id)
          VALUES ('a@test.mg', 'acceptee', now(), '2026-12-05 08:00', 1), ('b@test.mg', 'envoyee', now(), null, 2);
        INSERT INTO securite.permissions (code, nom, module)
          VALUES ('roles.creer', 'x', 'roles'), ('roles.lire', 'x', 'roles') ON CONFLICT DO NOTHING;
      `);
    }
    await db.exec(readFileSync(join(DOSSIER, migration, 'migration.sql'), 'utf8'));
  }
  prisma = new PrismaClient({ adapter: new PrismaPGlite(db) });
  const service = prisma as unknown as PrismaService;
  const notifications = new NotificationService(service, { declencher: vi.fn() } as never);
  const keycloak = {
    mettreAJourUtilisateur: vi.fn(),
    activerUtilisateur: vi.fn(),
    desactiverUtilisateur: vi.fn(),
    motDePasseChoisiLe: vi.fn(async () => null),
    supprimerUtilisateur: vi.fn(),
    creerUtilisateur: vi.fn(async () => ({
      utilisateur: { id: crypto.randomUUID() },
      cree: true,
    })),
    envoyerEmailActions: vi.fn(),
  } as never;
  invitations = new InvitationsService(service, keycloak, notifications);
  utilisateurs = new UtilisateurService(
    service,
    keycloak,
    invitations,
    { revoquerToutesSessions: vi.fn() } as never,
    notifications,
  );
  groupes = new GroupesService(service, notifications);
  roles = new RolesService(service, notifications);
  titres = new SuperAdminService(notifications);
}, 60_000);

afterAll(async () => {
  await prisma?.$disconnect();
  await db?.close();
});

beforeEach(async () => {
  await prisma.notification.deleteMany();
  await prisma.invitation.deleteMany();
  await prisma.groupe.deleteMany();
  await prisma.utilisateur.deleteMany({ where: { id: { gt: 2 } } });
  const role = await prisma.role.upsert({
    where: { code: 'GESTION' },
    create: { code: 'GESTION', nom: 'Gestion' },
    update: {},
  });
  await prisma.utilisateur.createMany({
    data: IDS.map((id) => ({
      id,
      nom: `U${id}`,
      email: mail(id),
      actif: id !== DESACTIVE,
      superAdmin:
        id === PRINCIPAL.id ? 'PRINCIPAL' : id === SIMPLE.id || id === AUTRE_SIMPLE ? 'SIMPLE' : null,
      premiereConnexionLe: id === JAMAIS_CONNECTE ? null : new Date(),
    })),
  });
  await prisma.utilisateurRole.createMany({
    data: [AVEC_DROITS, DESACTIVE].map((utilisateurId) => ({ utilisateurId, roleId: role.id })),
  });
  groupe = (await prisma.groupe.create({ data: { code: 'G', nom: 'Groupe' } })).id;
});

describe('Migration', () => {
  it('reprend la première connexion et retire les permissions de gestion', async () => {
    const [accepte, jamais, systeme] = await Promise.all(
      [1, 2, 0].map((id) => prisma.utilisateur.findUniqueOrThrow({ where: { id } })),
    );
    expect(accepte.premiereConnexionLe).toEqual(new Date('2026-12-05T08:00:00Z'));
    expect(jamais.premiereConnexionLe).toBeNull();
    expect(systeme.premiereConnexionLe).toBeNull();
    const codes = (await prisma.permission.findMany()).map((p) => p.code);
    expect(codes).toContain('roles.lire');
    expect(codes).not.toContain('roles.creer');
  });

  it('la base refuse deux principaux et un principal désactivé', async () => {
    await expect(
      prisma.utilisateur.update({ where: { id: SIMPLE.id }, data: { superAdmin: 'PRINCIPAL' } }),
    ).rejects.toThrow();
    await expect(
      prisma.utilisateur.update({ where: { id: PRINCIPAL.id }, data: { actif: false } }),
    ).rejects.toThrow();
  });
});

describe('Droits sur les comptes', () => {
  const nom = { nom: 'Nouveau nom' };
  const email = { email: 'nouveau@test.mg' };
  /** [action, ordinaire, super admin simple, principal] */
  const CAS: [string, (a: Acteur) => Promise<unknown>, number, number, number][] = [
    ['inviter sans droits', (a) => utilisateurs.creer(a, { nom: 'N', email: 'n@test.mg' }), 200, 200, 200],
    ['inviter avec un rôle', (a) => utilisateurs.creer(a, { nom: 'N', email: 'n@test.mg', roles: ['GESTION'] }), 403, 200, 200],
    ['inviter avec un groupe', (a) => utilisateurs.creer(a, { nom: 'N', email: 'n@test.mg', groupes: [groupe] }), 403, 200, 200],
    ['nom d’un compte ordinaire', (a) => utilisateurs.modifier(a, AVEC_DROITS, nom), 200, 200, 200],
    ['e-mail d’un compte sans droits', (a) => utilisateurs.modifier(a, SANS_DROITS, email), 200, 200, 200],
    ['e-mail d’un compte avec droits', (a) => utilisateurs.modifier(a, AVEC_DROITS, email), 403, 200, 200],
    ['désactiver un compte ordinaire', (a) => utilisateurs.desactiver(a, AVEC_DROITS), 200, 200, 200],
    ['réactiver un compte avec droits', (a) => utilisateurs.reactiver(a, DESACTIVE), 403, 200, 200],
    ['nom d’un super admin', (a) => utilisateurs.modifier(a, AUTRE_SIMPLE, nom), 403, 403, 200],
    ['e-mail d’un super admin', (a) => utilisateurs.modifier(a, AUTRE_SIMPLE, email), 403, 403, 200],
    ['désactiver un super admin', (a) => utilisateurs.desactiver(a, AUTRE_SIMPLE), 403, 403, 200],
    ['rôles d’un super admin', (a) => utilisateurs.definirRoles(a, AUTRE_SIMPLE, ['GESTION']), 403, 403, 200],
    ['groupes d’un super admin', (a) => utilisateurs.definirGroupes(a, AUTRE_SIMPLE, [groupe]), 403, 403, 200],
    ['ajouter un super admin à un groupe', (a) => groupes.definirMembres(a, groupe, { utilisateurs: [AUTRE_SIMPLE] }), 403, 403, 200],
    ['désactiver le principal', (a) => utilisateurs.desactiver(a, PRINCIPAL.id), 403, 403, 409],
    ['nommer', (a) => titres.nommer(a, AVEC_DROITS, mail(AVEC_DROITS)), 403, 403, 200],
    ['retirer', (a) => titres.retirer(a, AUTRE_SIMPLE), 403, 403, 200],
    ['transmettre', (a) => titres.transmettre(a, AUTRE_SIMPLE, mail(AUTRE_SIMPLE)), 403, 403, 200],
  ];

  it.each(
    CAS.flatMap(([nomCas, action, ordinaire, simple, principal]) => [
      { cas: nomCas, qui: 'utilisateur ordinaire', action, acteur: ORDINAIRE, attendu: ordinaire },
      { cas: nomCas, qui: 'super admin', action, acteur: SIMPLE, attendu: simple },
      { cas: nomCas, qui: 'principal', action, acteur: PRINCIPAL, attendu: principal },
    ]),
  )('$cas — $qui : $attendu', async ({ action, acteur, attendu }) => {
    expect(await statut(action(acteur))).toBe(attendu);
  });

  it('réactiver un compte sans droits reste ouvert', async () => {
    await prisma.utilisateurRole.deleteMany({ where: { utilisateurId: DESACTIVE } });
    expect(await statut(utilisateurs.reactiver(ORDINAIRE, DESACTIVE))).toBe(200);
  });

  it('un super admin gère ses propres droits et son nom, pas son e-mail', async () => {
    expect(await statut(utilisateurs.definirRoles(SIMPLE, SIMPLE.id, ['GESTION']))).toBe(200);
    expect(await statut(groupes.definirMembres(SIMPLE, groupe, { utilisateurs: [SIMPLE.id] }))).toBe(200);
    expect(await statut(utilisateurs.modifier(SIMPLE, SIMPLE.id, nom))).toBe(200);
    expect(await statut(utilisateurs.modifier(SIMPLE, SIMPLE.id, email))).toBe(403);
  });

  it('un groupe avec un super admin reste modifiable tant que lui ne bouge pas', async () => {
    await groupes.definirMembres(PRINCIPAL, groupe, { utilisateurs: [AUTRE_SIMPLE] });
    expect(
      await statut(groupes.definirMembres(SIMPLE, groupe, { utilisateurs: [AUTRE_SIMPLE, SANS_DROITS] })),
    ).toBe(200);
    expect(await statut(groupes.definirMembres(SIMPLE, groupe, { utilisateurs: [SANS_DROITS] }))).toBe(403);
  });

  it('refuse d’annuler l’invitation d’un super admin', async () => {
    const creer = (utilisateurId: number) =>
      prisma.invitation.create({
        data: { email: mail(utilisateurId), utilisateurId, statut: 'EXPIREE', expireLe: new Date() },
      });
    expect(await statut(invitations.annuler((await creer(PRINCIPAL.id)).id))).toBe(409);
    expect((await utilisateurs.obtenir(PRINCIPAL.id)).actif).toBe(true);
    expect(await statut(invitations.annuler((await creer(JAMAIS_CONNECTE)).id))).toBe(200);
  });
});

describe('Titre de super admin', () => {
  it('nomme, sans toucher aux rôles, et prévient la personne et les autres super admins', async () => {
    await titres.nommer(PRINCIPAL, AVEC_DROITS, ` ${mail(AVEC_DROITS).toUpperCase()} `);
    expect(await utilisateurs.obtenir(AVEC_DROITS)).toMatchObject({
      superAdmin: 'SIMPLE',
      roles: [{ code: 'GESTION' }],
    });
    const { message, destinataires } = await prisma.notification.findFirstOrThrow({
      include: { destinataires: true },
    });
    expect(message).toBe('U101 a nommé « U105 » super admin.');
    expect(destinataires.map((d) => d.utilisateurId).sort((a, b) => a - b)).toEqual([SIMPLE.id, AUTRE_SIMPLE, AVEC_DROITS]);
  });

  it.each([
    ['e-mail différent', SANS_DROITS, mail(AVEC_DROITS), 400],
    ['jamais connecté', JAMAIS_CONNECTE, mail(JAMAIS_CONNECTE), 409],
    ['compte désactivé', DESACTIVE, mail(DESACTIVE), 409],
    ['déjà super admin', AUTRE_SIMPLE, mail(AUTRE_SIMPLE), 409],
    ['inconnu', 999, 'x@test.mg', 404],
  ])('refuse de nommer : %s', async (_nom, id, confirmation, attendu) => {
    const avant = id === 999 ? null : await titre(id);
    expect(await statut(titres.nommer(PRINCIPAL, id, confirmation))).toBe(attendu);
    if (id !== 999) expect(await titre(id)).toBe(avant);
  });

  it('retire le titre, mais jamais celui du principal', async () => {
    await titres.retirer(PRINCIPAL, AUTRE_SIMPLE);
    expect(await titre(AUTRE_SIMPLE)).toBeNull();
    expect(await statut(titres.retirer(PRINCIPAL, PRINCIPAL.id))).toBe(409);
    expect(await statut(titres.retirer(PRINCIPAL, AVEC_DROITS))).toBe(409);
  });

  it('transmet le titre une seule fois : l’ancien principal devient simple', async () => {
    expect(await statut(titres.transmettre(PRINCIPAL, AVEC_DROITS, mail(AVEC_DROITS)))).toBe(409);
    expect(await statut(titres.transmettre(PRINCIPAL, SIMPLE.id, 'autre@test.mg'))).toBe(400);
    await titres.transmettre(PRINCIPAL, SIMPLE.id, mail(SIMPLE.id));
    expect([await titre(PRINCIPAL.id), await titre(SIMPLE.id)]).toEqual(['SIMPLE', 'PRINCIPAL']);
    // Session encore ouverte avec l'ancien titre : la base fait foi.
    expect(await statut(titres.transmettre(PRINCIPAL, AUTRE_SIMPLE, mail(AUTRE_SIMPLE)))).toBe(403);
  });

  it('donne la gestion des comptes, aucune donnée métier', async () => {
    const droits = new AuthorizationService(prisma as unknown as PrismaService);
    const { permissions, superAdmin } = (await droits.chargerUtilisateurAuthentifie(SIMPLE.id))!;
    expect(superAdmin).toBe('SIMPLE');
    expect(permissions).toEqual([...PERMISSIONS_SUPER_ADMIN].sort());
    expect((await droits.chargerUtilisateurAuthentifie(SANS_DROITS))!.permissions).toEqual([]);
  });

  it('prévient les super admins d’une invitation, même sans rôle', async () => {
    await utilisateurs.creer(ORDINAIRE, { nom: 'N', email: 'n@test.mg' });
    const { destinataires } = await prisma.notification.findFirstOrThrow({
      where: { type: 'UTILISATEUR_CREE' },
      include: { destinataires: true },
    });
    expect(destinataires.map((d) => d.utilisateurId).sort((a, b) => a - b)).toEqual([101, 102, 104]);
  });

  it('journalise les rôles réellement donnés ou retirés', async () => {
    const entrees = () =>
      prisma.journalAction.count({ where: { tableCible: 'utilisateur_roles', identifiantLigne: { startsWith: `${AVEC_DROITS}:` } } });
    const avant = await entrees();
    await utilisateurs.definirRoles(PRINCIPAL, AVEC_DROITS, ['GESTION']);
    expect(await entrees()).toBe(avant);
    await utilisateurs.definirRoles(PRINCIPAL, AVEC_DROITS, []);
    expect(await entrees()).toBe(avant + 1);
  });

  it('journalise les permissions d’un rôle et les rôles d’un groupe, sans les lignes inchangées', async () => {
    await prisma.permission.createMany({
      data: ['utilisateurs.lire', 'roles.lire'].map((code) => ({ code, nom: code, module: 'essai' })),
      skipDuplicates: true,
    });
    const operations = async (tableCible: string, debut: string) =>
      (await prisma.journalAction.findMany({
        where: { tableCible, identifiantLigne: { startsWith: `${debut}:` } },
        orderBy: { id: 'asc' },
      })).map((e) => e.operation);
    const role = await roles.creer({ code: 'JOURNAL', nom: 'Journal' });
    await roles.definirPermissions(role.id, { permissions: ['utilisateurs.lire', 'roles.lire'] });
    await roles.definirPermissions(role.id, { permissions: ['utilisateurs.lire'] });
    expect(await operations('role_permissions', String(role.id))).toEqual([
      'CREATION', 'CREATION', 'SUPPRESSION_PHYSIQUE',
    ]);

    await groupes.definirRoles(groupe, { roles: ['JOURNAL'] });
    await groupes.definirRoles(groupe, { roles: ['JOURNAL'] });
    await groupes.definirRoles(groupe, { roles: [] });
    expect(await operations('groupe_roles', String(groupe))).toEqual(['CREATION', 'SUPPRESSION_PHYSIQUE']);
  });
});

describe('Désignation par le script d’installation', () => {
  const designer = (id: number, reprendre?: boolean) =>
    prisma.$transaction((tx) => designerPrincipal(tx, id, reprendre));

  it('désigne le premier, ne remplace le titulaire que sur demande', async () => {
    await prisma.utilisateur.update({ where: { id: PRINCIPAL.id }, data: { superAdmin: null } });
    expect(await designer(AVEC_DROITS)).toBe('designe');
    expect(await designer(AVEC_DROITS)).toBe('deja_principal');
    expect(await designer(SANS_DROITS)).toBe('autre_principal');
    expect(await titre(SANS_DROITS)).toBeNull();
    expect(await designer(SANS_DROITS, true)).toBe('designe');
    expect([await titre(AVEC_DROITS), await titre(SANS_DROITS)]).toEqual(['SIMPLE', 'PRINCIPAL']);
  });
});
