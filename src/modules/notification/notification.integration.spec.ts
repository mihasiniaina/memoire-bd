import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PrismaPGlite } from 'pglite-prisma-adapter';
import { PrismaClient } from '../../generated/prisma/client.js';
import type { EventPublisher } from '../../infrastructure/messaging/event-publisher.js';
import type { PrismaService } from '../../infrastructure/prisma/prisma.service.js';
import { NotificationPurgeService } from './notification-purge.service.js';
import { NotificationLectureService } from './notification-lecture.service.js';
import { NotificationRelaisService, type MessageNotification } from './notification-relais.service.js';
import { NotificationService } from './notification.service.js';

vi.hoisted(() => {
  process.env.NODE_ENV = 'development';
});

/**
 * Bout à bout sur PostgreSQL (PGlite, toutes les migrations) : résolution des
 * destinataires par rôle et par groupe, lecture paginée, marquage, relais.
 */
const DOSSIER = join(process.cwd(), 'prisma', 'migrations');
const ACTEUR = 1;
const PAR_ROLE = 2;
const PAR_GROUPE = 3;
const INACTIF = 4;
const SANS_PERMISSION = 5;
const DEMANDEUR = 6;

let db: PGlite;
let prisma: PrismaClient;
let notifications: NotificationService;
let lecture: NotificationLectureService;
let relais: NotificationRelaisService;
const publies: MessageNotification[] = [];

beforeAll(async () => {
  db = new PGlite({ extensions: { btree_gist } });
  for (const migration of readdirSync(DOSSIER).filter((n) => !n.endsWith('.toml')).sort()) {
    await db.exec(readFileSync(join(DOSSIER, migration, 'migration.sql'), 'utf8'));
  }
  await db.exec(`
    INSERT INTO utilisateur.utilisateur (id, nom, actif) VALUES
      (${ACTEUR}, 'Rasoa', true), (${PAR_ROLE}, 'Par rôle', true), (${PAR_GROUPE}, 'Par groupe', true),
      (${INACTIF}, 'Inactif', false), (${SANS_PERMISSION}, 'Sans permission', true), (${DEMANDEUR}, 'Demandeur', true);
    INSERT INTO securite.roles (id, code, nom, created_by, updated_by) VALUES (100, 'SUIVI_RH', 'Suivi RH', 1, 1);
    INSERT INTO securite.role_permissions (role_id, permission_id)
      SELECT 100, id FROM securite.permissions WHERE code = 'notifications.personnel';
    INSERT INTO securite.utilisateur_roles (utilisateur_id, role_id) VALUES
      (${ACTEUR}, 100), (${PAR_ROLE}, 100), (${INACTIF}, 100);
    INSERT INTO securite.groupes (id, code, nom, created_by, updated_by) VALUES (200, 'RH', 'RH', 1, 1);
    INSERT INTO securite.groupe_roles (groupe_id, role_id) VALUES (200, 100);
    INSERT INTO securite.groupe_membres (groupe_id, utilisateur_id) VALUES (200, ${PAR_GROUPE});
  `);
  prisma = new PrismaClient({ adapter: new PrismaPGlite(db) });
  const publisher = {
    publier: async (_e: string, message: MessageNotification) => void publies.push(message),
  } as unknown as EventPublisher;
  relais = new NotificationRelaisService(prisma as unknown as PrismaService, publisher);
  notifications = new NotificationService(prisma as unknown as PrismaService, relais);
  lecture = new NotificationLectureService(prisma as unknown as PrismaService);
}, 60_000);

afterAll(async () => {
  await prisma?.$disconnect();
  await db?.close();
});

const nouvelAgent = (n: number) =>
  prisma.$transaction((tx) =>
    notifications.enregistrer(
      { type: 'AGENT_CREE', acteurId: ACTEUR, ressourceId: String(n), libelle: `Agent ${n}` },
      tx as never,
    ),
  );

describe('notifications sur PostgreSQL', () => {
  it('cible les détenteurs actifs de la permission, par rôle ou par groupe, sauf l’auteur', async () => {
    const id = await nouvelAgent(1);
    const destinataires = await prisma.notificationDestinataire.findMany({
      where: { notificationId: id! },
      select: { utilisateurId: true, statut: true },
      orderBy: { utilisateurId: 'asc' },
    });
    expect(destinataires).toEqual([
      { utilisateurId: PAR_ROLE, statut: 'NON_LUE' },
      { utilisateurId: PAR_GROUPE, statut: 'NON_LUE' },
    ]);
  });

  it('une notification ciblée ne va qu’aux utilisateurs nommés', async () => {
    const id = await notifications.enregistrer({
      type: 'SUPPRESSION_APPROUVEE',
      acteurId: ACTEUR,
      ressourceId: '9',
      libelle: 'Agent 9',
      cibles: [DEMANDEUR],
    });
    const n = await prisma.notification.findUniqueOrThrow({
      where: { id: id! },
      include: { destinataires: true },
    });
    expect(n.destinataires.map((d) => d.utilisateurId)).toEqual([DEMANDEUR]);
    expect(n.cliquable).toBe(false);
    expect(n.message).toBe('Rasoa a approuvé la suppression de « Agent 9 ».');
  });

  it('pagine par curseur, du plus récent au plus ancien', async () => {
    for (let i = 2; i <= 5; i++) await nouvelAgent(i);
    const p1 = await lecture.lister(PAR_ROLE, { taille: 3 });
    const p2 = await lecture.lister(PAR_ROLE, { taille: 3, curseur: p1.curseurSuivant! });

    const titres = [...p1.notifications, ...p2.notifications].map((n) => n.payload.libelle);
    expect(titres).toEqual(['Agent 5', 'Agent 4', 'Agent 3', 'Agent 2', 'Agent 1']);
    expect(p2.curseurSuivant).toBeNull();
    expect(p1.notifications[0]).toMatchObject({ acteurNom: 'Rasoa', statut: 'NON_LUE', cliquable: true });
  });

  it('le clic marque lue, une seule fois, et seulement pour son destinataire', async () => {
    const { notifications: [premiere] } = await lecture.lister(PAR_ROLE, { taille: 1 });
    expect(await lecture.compterNonLues(PAR_ROLE)).toBe(5);

    await lecture.marquerLue(PAR_ROLE, premiere.id);
    await lecture.marquerLue(PAR_ROLE, premiere.id);
    expect(await lecture.compterNonLues(PAR_ROLE)).toBe(4);
    expect(await lecture.compterNonLues(PAR_GROUPE)).toBe(5);

    await expect(lecture.marquerLue(SANS_PERMISSION, premiere.id)).rejects.toThrow('introuvable');
  });

  it('l’ouverture du panneau ne marque que les non cliquables affichées', async () => {
    const page = await lecture.lister(DEMANDEUR, { taille: 10 });
    const cliquable = await notifications.enregistrer({
      type: 'SUPPRESSION_REJETEE', acteurId: ACTEUR, ressourceId: '10', libelle: 'X', cibles: [DEMANDEUR],
    });
    const ids = [...page.notifications.map((n) => n.id), cliquable!.toString()];

    expect(await lecture.marquerNonCliquablesAffichees(DEMANDEUR, ids)).toBe(1);
    const statuts = (await lecture.lister(DEMANDEUR, { taille: 10 })).notifications.map((n) => [n.cliquable, n.statut]);
    expect(statuts).toEqual([[true, 'NON_LUE'], [false, 'LUE']]);
  });

  it('le relais publie chaque notification une fois puis la marque publiée', async () => {
    await relais.relayer();
    await relais.relayer();
    const total = await prisma.notification.count();
    expect(publies).toHaveLength(total);
    expect(await prisma.notification.count({ where: { publieeLe: null } })).toBe(0);
    expect(publies[0].destinataires.sort((a, b) => a - b)).toEqual([PAR_ROLE, PAR_GROUPE]);
  });

  it('une transaction annulée n’écrit pas de notification', async () => {
    const avant = await prisma.notification.count();
    await expect(
      prisma.$transaction(async (tx) => {
        await notifications.enregistrer({ type: 'AGENT_CREE', acteurId: ACTEUR, ressourceId: '99' }, tx as never);
        throw new Error('échec métier');
      }),
    ).rejects.toThrow('échec métier');
    expect(await prisma.notification.count()).toBe(avant);
  });

  it('purge lues après 15 jours de lecture, non lues après 45 jours, puis les orphelines', async () => {
    const jours = (n: number) => new Date(Date.now() - n * 24 * 60 * 60 * 1000);
    const purge = new NotificationPurgeService(prisma as unknown as PrismaService);
    await prisma.notificationDestinataire.deleteMany();
    await prisma.notification.deleteMany();

    const creer = (destinataires: { statut: 'LUE' | 'NON_LUE'; lueLe?: Date; creeeLe: Date }[]) =>
      prisma.notification.create({
        data: {
          type: 'AGENT_CREE', action: 'CREATION', niveau: 'INFORMATION', categorie: 'PERMISSION', ressourceType: 'agent',
          cliquable: true, titre: 't', message: 'm', publieeLe: new Date(),
          destinataires: {
            create: destinataires.map((d, i) => ({ ...d, utilisateurId: [PAR_ROLE, PAR_GROUPE][i] })),
          },
        },
      });
    const lueRecemment = await creer([{ statut: 'LUE', lueLe: jours(14), creeeLe: jours(60) }]);
    const lueAncienne = await creer([{ statut: 'LUE', lueLe: jours(16), creeeLe: jours(20) }]);
    const nonLueRecente = await creer([{ statut: 'NON_LUE', creeeLe: jours(44) }]);
    const mixte = await creer([
      { statut: 'NON_LUE', creeeLe: jours(46) },
      { statut: 'NON_LUE', creeeLe: jours(10) },
    ]);
    const nonPubliee = await creer([{ statut: 'LUE', lueLe: jours(30), creeeLe: jours(30) }]);
    await prisma.notification.update({ where: { id: nonPubliee.id }, data: { publieeLe: null } });

    expect(await purge.purger()).toEqual({ lues: 2, nonLues: 1, notifications: 1 });

    const restantes = (await prisma.notification.findMany({ select: { id: true } })).map((n) => n.id);
    expect(restantes.sort()).toEqual([lueRecemment.id, nonLueRecente.id, mixte.id, nonPubliee.id].sort());
    expect(restantes).not.toContain(lueAncienne.id);
    expect(await prisma.notificationDestinataire.count({ where: { notificationId: mixte.id } })).toBe(1);
  });
});
