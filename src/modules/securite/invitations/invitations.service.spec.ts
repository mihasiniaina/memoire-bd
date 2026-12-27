import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import { ClsServiceManager } from 'nestjs-cls';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PrismaPGlite } from 'pglite-prisma-adapter';
import { PrismaClient } from '../../../generated/prisma/client.js';
import type { StatutInvitation } from '../../../generated/prisma/enums.js';
import { AuditContextService } from '../../../infrastructure/audit/audit-context.service.js';
import { installerExtensions, type PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { AuthService } from '../../auth/auth.service.js';
import { KeycloakAdminError } from '../../auth/keycloak/keycloak-admin.service.js';
import { NotificationService } from '../../notification/notification.service.js';
import { InvitationsService } from './invitations.service.js';

const DOSSIER = join(process.cwd(), 'prisma', 'migrations');
const MIGRATION = '20261227150000_invitations_acceptees';
const HIER = new Date(Date.now() - 86_400_000);
const DEMAIN = new Date(Date.now() + 86_400_000);
const RESPONSABLE = 50;
/** Un invité neuf par test : le journal garde un lien vers les comptes, qu'on ne peut plus effacer. */
let INVITE = 60;
let KC: string;

let db: PGlite;
let prisma: PrismaClient;
let service: InvitationsService;
let audit: AuditContextService;
/** Faux Keycloak : un compte, sa date de mot de passe et une panne éventuelle. */
let compte: { existe: boolean; actif: boolean; motDePasseLe: Date | null };
let panne: Set<string>;
let auMilieu: (() => Promise<void> | void) | null;

const appel = (nom: string, action: () => unknown) =>
  vi.fn(async () => {
    if (panne.has(nom)) throw new Error('Keycloak en panne');
    return action();
  });
const keycloak = {
  motDePasseChoisiLe: appel('verifier', async () => {
    await auMilieu?.();
    return compte.motDePasseLe;
  }),
  desactiverUtilisateur: appel('bloquer', () => {
    if (!compte.existe) throw new KeycloakAdminError('absent', 404);
    compte.actif = false;
  }),
  activerUtilisateur: appel('debloquer', () => {
    compte.actif = true;
  }),
  supprimerUtilisateur: appel('supprimer', () => {
    compte.existe = false;
  }),
  envoyerEmailActions: appel('envoyer', () => auMilieu?.()),
};

const enRequete = <T>(fn: () => Promise<T>) =>
  ClsServiceManager.getClsService().run(async () => {
    audit.setActorId(RESPONSABLE);
    audit.setAction('Annuler une invitation non acceptée');
    return fn();
  });
const statutHttp = async (action: Promise<unknown>): Promise<number> => {
  try {
    await action;
    return 200;
  } catch (erreur) {
    const http = erreur as { getStatus?: () => number };
    if (!http.getStatus) throw erreur;
    return http.getStatus();
  }
};
const inviter = async (statut: StatutInvitation = 'ENVOYEE', expireLe = DEMAIN) =>
  (
    await prisma.invitation.create({
      data: { email: `i${INVITE}@gmail.com`, keycloakId: KC, utilisateurId: INVITE, statut, expireLe, createdAt: new Date(HIER.getTime() - 60_000) },
    })
  ).id;
const relire = (id: number) => prisma.invitation.findUniqueOrThrow({ where: { id } });
const invite = () => prisma.utilisateur.findUnique({ where: { id: INVITE } });

beforeAll(async () => {
  db = new PGlite({ extensions: { btree_gist } });
  for (const migration of readdirSync(DOSSIER)
    .filter((nom) => !nom.endsWith('.toml'))
    .sort()) {
    if (migration === MIGRATION) {
      await db.exec(`
        INSERT INTO utilisateur.utilisateur (id, nom, premiere_connexion_le)
          VALUES (1, 'Entré tard', '2026-12-10 08:00'), (2, 'Jamais venu', NULL);
        INSERT INTO securite.invitations (id, email, statut, expire_le, utilisateur_id) VALUES
          (901, 'a@test.mg', 'expiree', now(), 1), (902, 'a@test.mg', 'annulee', now(), 1),
          (903, 'b@test.mg', 'expiree', now(), 2);`);
    }
    await db.exec(readFileSync(join(DOSSIER, migration, 'migration.sql'), 'utf8'));
  }
  await db.exec(`INSERT INTO utilisateur.utilisateur (id, nom) VALUES (${RESPONSABLE}, 'Responsable')`);
  audit = new AuditContextService(ClsServiceManager.getClsService());
  prisma = installerExtensions(new PrismaClient({ adapter: new PrismaPGlite(db) }), audit) as PrismaClient;
  const base = prisma as unknown as PrismaService;
  service = new InvitationsService(
    base,
    keycloak as never,
    new NotificationService(base, { declencher: vi.fn() } as never, audit),
    audit,
  );
}, 60_000);

afterAll(async () => {
  await prisma?.$disconnect();
  await db?.close();
});

beforeEach(async () => {
  await prisma.invitation.deleteMany({ where: { id: { lt: 900 } } });
  INVITE += 1;
  KC = crypto.randomUUID();
  await prisma.utilisateur.create({
    data: { id: INVITE, nom: 'Invité', email: `i${INVITE}@gmail.com`, keycloakId: KC },
  });
  compte = { existe: true, actif: true, motDePasseLe: null };
  panne = new Set();
  auMilieu = null;
  vi.clearAllMocks();
});

it('la migration corrige les invitations des comptes déjà utilisés, sans toucher aux autres', async () => {
  expect(await relire(901)).toMatchObject({ statut: 'ACCEPTEE', accepteeLe: new Date('2026-12-10T08:00:00Z') });
  expect((await relire(902)).statut).toBe('ANNULEE');
  expect((await relire(903)).statut).toBe('EXPIREE');
  expect(await prisma.journalAction.count({ where: { identifiantLigne: '901', operation: 'MODIFICATION' } })).toBe(0);
});

describe('Liste', () => {
  it.each(['EN_ATTENTE', 'ENVOYEE', 'ECHEC', 'EXPIREE'] as const)(
    '%s devient acceptée dès que le mot de passe est choisi, au nom de la personne',
    async (statut) => {
      const id = await inviter(statut);
      compte.motDePasseLe = HIER;
      await enRequete(() => service.lister());
      expect(await relire(id)).toMatchObject({ statut: 'ACCEPTEE', accepteeLe: HIER });
      const entree = await prisma.journalAction.findFirstOrThrow({
        where: { tableCible: 'invitations', identifiantLigne: String(id), operation: 'MODIFICATION' },
      });
      expect(entree).toMatchObject({ utilisateurId: INVITE, actionMetier: 'Création du compte par l’invitation' });
    },
  );

  it('n’expire pas une invitation dont le compte est créé, expire les autres', async () => {
    const id = await inviter('ENVOYEE', HIER);
    await service.lister();
    expect((await relire(id)).statut).toBe('EXPIREE');
    await prisma.invitation.update({ where: { id }, data: { statut: 'ENVOYEE' } });
    compte.motDePasseLe = HIER;
    await service.lister();
    expect((await relire(id)).statut).toBe('ACCEPTEE');
  });

  it('ignore un mot de passe plus ancien que l’invitation', async () => {
    const id = await inviter();
    compte.motDePasseLe = new Date('2020-01-01');
    await service.lister();
    expect((await relire(id)).statut).toBe('ENVOYEE');
  });

  it('s’affiche avec les derniers états connus si Keycloak est en panne', async () => {
    const id = await inviter();
    panne.add('verifier');
    expect((await service.lister()).find((i) => i.id === id)?.statut).toBe('ENVOYEE');
  });

  it('ne vérifie qu’une fois pour deux demandes simultanées', async () => {
    await inviter();
    // 903 n'a pas d'identité Keycloak : une seule invitation est vérifiée.
    await Promise.all([service.synchroniser(), service.synchroniser()]);
    expect(keycloak.motDePasseChoisiLe).toHaveBeenCalledTimes(1);
  });
});

describe('Annuler', () => {
  it.each(['EN_ATTENTE', 'ENVOYEE', 'ECHEC', 'EXPIREE'] as const)('%s : supprime le compte jamais créé', async (statut) => {
    const id = await inviter(statut);
    expect(await service.annuler(id)).toMatchObject({ statut: 'ANNULEE', utilisateurId: null });
    expect(await invite()).toBeNull();
    expect(compte.existe).toBe(false);
  });

  it.each([
    ['mot de passe choisi', async () => void (compte.motDePasseLe = HIER)],
    [
      'déjà connecté',
      () => prisma.utilisateur.update({ where: { id: INVITE }, data: { premiereConnexionLe: HIER } }),
    ],
  ])('refuse (%s), garde le compte et marque l’invitation acceptée', async (_nom, preparer) => {
    const id = await inviter('EXPIREE');
    await preparer();
    await expect(service.annuler(id)).rejects.toThrow(/désactivez-le/);
    expect((await relire(id)).statut).toBe('ACCEPTEE');
    expect((await invite())?.actif).toBe(true);
    expect(compte).toMatchObject({ existe: true, actif: true });
  });

  it('bloque le compte avant de vérifier : le mot de passe choisi juste avant est vu', async () => {
    const id = await inviter();
    let actifPendantLaVerification: boolean | undefined;
    auMilieu = () => {
      actifPendantLaVerification = compte.actif;
      compte.motDePasseLe = HIER;
    };
    expect(await statutHttp(service.annuler(id))).toBe(409);
    expect(actifPendantLaVerification).toBe(false);
    expect(compte.actif).toBe(true);
  });

  it('garde le compte si la personne se connecte pendant l’annulation', async () => {
    const id = await inviter();
    auMilieu = async () =>
      void (await prisma.utilisateur.update({ where: { id: INVITE }, data: { premiereConnexionLe: new Date() } }));
    expect(await statutHttp(service.annuler(id))).toBe(409);
    expect((await invite())?.actif).toBe(true);
    expect(compte).toMatchObject({ existe: true, actif: true });
  });

  it.each(['bloquer', 'verifier'])('ne supprime rien si Keycloak tombe en panne (%s)', async (etape) => {
    const id = await inviter();
    panne.add(etape);
    expect(await statutHttp(service.annuler(id))).toBe(502);
    expect((await relire(id)).statut).toBe('ENVOYEE');
    expect((await invite())?.actif).toBe(true);
    expect(compte).toMatchObject({ existe: true, actif: true });
  });

  it('reprend une annulation interrompue, compte resté bloqué', async () => {
    const id = await inviter();
    compte.actif = false;
    expect((await service.annuler(id)).statut).toBe('ANNULEE');
  });

  it('aboutit si l’identité Keycloak n’existe plus', async () => {
    const id = await inviter();
    compte.existe = false;
    expect((await service.annuler(id)).statut).toBe('ANNULEE');
  });

  it('laisse le compte bloqué quand une autre annulation a abouti', async () => {
    const id = await inviter();
    auMilieu = async () => {
      auMilieu = null;
      await prisma.utilisateur.update({ where: { id: INVITE }, data: { actif: false } });
      await prisma.invitation.update({ where: { id }, data: { statut: 'ANNULEE' } });
    };
    expect(await statutHttp(service.annuler(id))).toBe(409);
    expect(compte.actif).toBe(false);
  });

  it.each(['ACCEPTEE', 'ANNULEE'] as const)('refuse sans appeler Keycloak : %s', async (statut) => {
    const id = await inviter(statut);
    expect(await statutHttp(service.annuler(id))).toBe(409);
    expect(await statutHttp(service.renvoyer(id))).toBe(409);
    expect(keycloak.desactiverUtilisateur).not.toHaveBeenCalled();
    expect(await statutHttp(service.annuler(99_999))).toBe(404);
  });
});

describe('Renvoyer', () => {
  it('débloque le compte, repousse l’expiration et envoie', async () => {
    const id = await inviter('EXPIREE', HIER);
    compte.actif = false;
    const resultat = await service.renvoyer(id);
    expect(resultat.statut).toBe('ENVOYEE');
    expect(resultat.expireLe.getTime()).toBeGreaterThan(Date.now());
    expect(compte.actif).toBe(true);
  });

  it('refuse si le compte est créé, sans envoyer d’e-mail', async () => {
    const id = await inviter('EXPIREE');
    compte.motDePasseLe = HIER;
    expect(await statutHttp(service.renvoyer(id))).toBe(409);
    expect((await relire(id)).statut).toBe('ACCEPTEE');
    expect(keycloak.envoyerEmailActions).not.toHaveBeenCalled();
  });

  it('refuse si Keycloak ne répond pas', async () => {
    const id = await inviter();
    panne.add('verifier');
    expect(await statutHttp(service.renvoyer(id))).toBe(502);
    expect((await relire(id)).statut).toBe('ENVOYEE');
  });

  it('n’écrase pas une annulation faite pendant l’envoi', async () => {
    const id = await inviter();
    keycloak.envoyerEmailActions.mockImplementationOnce(async () => {
      await prisma.invitation.update({ where: { id }, data: { statut: 'ANNULEE' } });
    });
    expect((await service.renvoyer(id)).statut).toBe('ANNULEE');
  });
});

it('la connexion accepte l’invitation du compte, même expirée et avec une autre adresse', async () => {
  const id = await inviter('EXPIREE', HIER);
  await prisma.utilisateur.update({ where: { id: INVITE }, data: { email: 'nouvelle@gmail.com' } });
  const auth = new AuthService(
    prisma as unknown as PrismaService,
    {
      echangerCode: async () => ({ claims: () => ({}) }),
      extraireIdentite: () => ({ sub: KC, email: 'nouvelle@gmail.com' }),
      creerUrlAutorisation: async () => new URL('http://localhost/'),
    } as never,
    { creerSession: async () => ({}), depuisReponse: () => ({}) } as never,
  );
  const { cookieTransaction } = await auth.demarrerConnexion();
  const { state } = await (auth as unknown as { dechiffrerTransaction(c: string): Promise<{ state: string }> })
    .dechiffrerTransaction(cookieTransaction);
  await auth.terminerConnexion(cookieTransaction, new URL(`http://localhost/?state=${state}`));
  expect(await relire(id)).toMatchObject({ statut: 'ACCEPTEE', updatedBy: INVITE });
  expect((await invite())?.premiereConnexionLe).not.toBeNull();
});
