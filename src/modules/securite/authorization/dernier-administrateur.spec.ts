import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PrismaPGlite } from 'pglite-prisma-adapter';
import { PrismaClient } from '../../../generated/prisma/client.js';
import type { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import type { NotificationService } from '../../notification/notification.service.js';
import { UtilisateurService } from '../../utilisateur/utilisateur.service.js';
import { GroupesService } from '../groupes/groupes.service.js';
import { InvitationsService } from '../invitations/invitations.service.js';

const DOSSIER = join(process.cwd(), 'prisma', 'migrations');
const ADMIN = 101;
const AUTRE = 102;

let db: PGlite;
let prisma: PrismaClient;
let utilisateurs: UtilisateurService;
let groupes: GroupesService;
let invitations: InvitationsService;
let groupeAdmin: number;

const inviter = (statut: 'ENVOYEE' | 'ACCEPTEE') =>
  prisma.invitation.create({
    data: { email: 'autre@test.mg', utilisateurId: AUTRE, statut, expireLe: new Date('2030-01-01') },
  });

const refuse = (action: Promise<unknown>) =>
  expect(action).rejects.toThrow(/plus aucun administrateur actif/);

beforeAll(async () => {
  db = new PGlite({ extensions: { btree_gist } });
  for (const migration of readdirSync(DOSSIER)
    .filter((nom) => !nom.endsWith('.toml'))
    .sort()) {
    await db.exec(readFileSync(join(DOSSIER, migration, 'migration.sql'), 'utf8'));
  }
  prisma = new PrismaClient({ adapter: new PrismaPGlite(db) });
  const notifications = {
    enregistrer: async () => null,
    publier: () => undefined,
    executerEtNotifier: (action: (tx: unknown) => Promise<unknown>) =>
      prisma.$transaction((tx) => action(tx)),
  } as unknown as NotificationService;
  const service = prisma as unknown as PrismaService;
  const keycloak = { supprimerUtilisateur: vi.fn(), desactiverUtilisateur: vi.fn() } as never;
  invitations = new InvitationsService(service, keycloak, notifications);
  utilisateurs = new UtilisateurService(
    service,
    keycloak,
    invitations,
    { revoquerToutesSessions: vi.fn() } as never,
    notifications,
  );
  groupes = new GroupesService(service, notifications);
}, 60_000);

afterAll(async () => {
  await prisma?.$disconnect();
  await db?.close();
});

beforeEach(async () => {
  await prisma.invitation.deleteMany();
  await prisma.groupe.deleteMany();
  await prisma.utilisateurRole.deleteMany();
  await prisma.utilisateur.deleteMany({ where: { id: { in: [ADMIN, AUTRE] } } });
  const role = await prisma.role.upsert({
    where: { code: 'ADMIN' },
    create: { code: 'ADMIN', nom: 'Administrateur', estSysteme: true },
    update: {},
  });
  await prisma.utilisateur.create({
    data: { id: ADMIN, nom: 'Admin', roles: { create: { roleId: role.id } } },
  });
  await prisma.utilisateur.create({ data: { id: AUTRE, nom: 'Autre' } });
  const groupe = await prisma.groupe.create({
    data: { code: 'G-ADMIN', nom: 'Admins', roles: { create: { roleId: role.id } } },
  });
  groupeAdmin = groupe.id;
});

describe('DRO-1 : dernier administrateur', () => {
  it('refuse de retirer son rôle ou de le désactiver, sans rien changer', async () => {
    await refuse(utilisateurs.definirRoles(ADMIN, []));
    await refuse(utilisateurs.desactiver(ADMIN));
    const { actif, roles } = await utilisateurs.obtenir(ADMIN);
    expect(actif).toBe(true);
    expect(roles.map((r) => r.code)).toEqual(['ADMIN']);
  });

  it('accepte dès qu’un autre administrateur existe', async () => {
    await utilisateurs.definirRoles(AUTRE, ['ADMIN']);
    await expect(utilisateurs.desactiver(ADMIN)).resolves.toMatchObject({ actif: false });
    await refuse(utilisateurs.definirRoles(AUTRE, []));
  });

  it('un invité qui n’a pas accepté ne compte pas', async () => {
    await utilisateurs.definirRoles(AUTRE, ['ADMIN']);
    const { id } = await inviter('ENVOYEE');
    await refuse(utilisateurs.desactiver(ADMIN));
    await prisma.invitation.update({ where: { id }, data: { statut: 'ACCEPTEE' } });
    await expect(utilisateurs.desactiver(ADMIN)).resolves.toMatchObject({ actif: false });
  });

  it('protège aussi l’administrateur qui l’est par un groupe', async () => {
    await utilisateurs.definirGroupes(AUTRE, [groupeAdmin]);
    await utilisateurs.definirRoles(ADMIN, []);

    await refuse(utilisateurs.definirGroupes(AUTRE, []));
    await refuse(groupes.definirMembres(groupeAdmin, { utilisateurs: [] }));
    await refuse(groupes.definirRoles(groupeAdmin, { roles: [] }));
    await refuse(groupes.modifier(groupeAdmin, { actif: false }));
    await expect(groupes.modifier(groupeAdmin, { nom: 'Renommé' })).resolves.toMatchObject({
      nom: 'Renommé',
    });
  });

  it('refuse d’annuler l’invitation du seul administrateur déjà connecté', async () => {
    await utilisateurs.definirRoles(AUTRE, ['ADMIN']);
    const { id } = await inviter('ENVOYEE');
    await prisma.session.create({
      data: {
        id: 's1',
        keycloakSub: 'x',
        accessTokenChiffre: 'x',
        refreshTokenChiffre: 'x',
        csrfTokenChiffre: 'x',
        accessExpireLe: new Date(),
        inactiviteExpireLe: new Date(),
        expirationAbsolue: new Date(),
        utilisateurId: AUTRE,
      },
    });
    await utilisateurs.definirRoles(ADMIN, []);

    await refuse(invitations.annuler(id));
    expect((await prisma.invitation.findUniqueOrThrow({ where: { id } })).statut).toBe('ENVOYEE');
    expect((await utilisateurs.obtenir(AUTRE)).actif).toBe(true);
  });

  it('ne bloque pas les autres comptes', async () => {
    await expect(utilisateurs.desactiver(AUTRE)).resolves.toMatchObject({ actif: false });
    await utilisateurs.definirRoles(ADMIN, ['ADMIN']);
  });
});
