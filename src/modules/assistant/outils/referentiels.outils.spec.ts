import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PrismaPGlite } from 'pglite-prisma-adapter';
import { PrismaClient } from '../../../generated/prisma/client.js';
import type { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { AgentRepository } from '../../agent/repositories/agent.repository.js';
import { AgentCategoryRepository } from '../../agent-category/repositories/agent-category.repository.js';
import { ReadAgentCategoryUseCase } from '../../agent-category/use-cases/agent-category.read.js';
import { SaveAgentCategoryUseCase } from '../../agent-category/use-cases/agent-category.save.js';
import { UpdateAgentCategoryUseCase } from '../../agent-category/use-cases/agent-category.update.js';
import type { UtilisateurAuthentifie } from '../../auth/auth.types.js';
import { LocationRepository } from '../../location/repositories/location.repository.js';
import { ReadLieuUseCase } from '../../location/use-cases/location.read.js';
import { SaveLieuUseCase } from '../../location/use-cases/location.save.js';
import { UpdateLieuUseCase } from '../../location/use-cases/location.update.js';
import { NotificationService } from '../../notification/notification.service.js';
import { AgenceRepository } from '../../organizational-structure/repositories/agence.repository.js';
import { DirectionRepository } from '../../organizational-structure/repositories/direction.repository.js';
import { ServiceRepository } from '../../organizational-structure/repositories/service.repository.js';
import { StructureOrganisationnelleRepository } from '../../organizational-structure/repositories/structure-orga.repository.js';
import { ReadAllAgencesUseCase } from '../../organizational-structure/use-cases/agence.read.js';
import { CreateAgenceUseCase } from '../../organizational-structure/use-cases/agence.save.js';
import { UpdateAgenceUseCase } from '../../organizational-structure/use-cases/agence.update.js';
import { ReadAllDirectionsUseCase } from '../../organizational-structure/use-cases/direction.read.js';
import { CreateDirectionUseCase } from '../../organizational-structure/use-cases/direction.save.js';
import { UpdateDirectionUseCase } from '../../organizational-structure/use-cases/direction.update.js';
import { ReadServiceUseCase } from '../../organizational-structure/use-cases/service.read.js';
import { CreateServiceUseCase } from '../../organizational-structure/use-cases/service.save.js';
import { UpdateServiceUseCase } from '../../organizational-structure/use-cases/service.update.js';
import { PrestationRepository } from '../../prestation/repositories/prestation.repository.js';
import { ReadPrestationUseCase } from '../../prestation/use-cases/prestation.read.js';
import { SavePrestationUseCase } from '../../prestation/use-cases/prestation.save.js';
import { UpdatePrestationUseCase } from '../../prestation/use-cases/prestation.update.js';
import { ProviderCategoryRepository } from '../../provider-category/repositories/provider-category.repository.js';
import { ReadProviderCategoryUseCase } from '../../provider-category/use-cases/provider-category.read.js';
import { SaveProviderCategoryUseCase } from '../../provider-category/use-cases/provider-category.save.js';
import { UpdateProviderCategoryUseCase } from '../../provider-category/use-cases/provider-category.update.js';
import { CODES_PERMISSIONS, PERMISSIONS } from '../../securite/permissions/permission-codes.js';
import { garderValeurs, type Valeurs } from '../domain/complement.js';
import type { OutilAction, OutilConsultation } from '../domain/outil.js';
import { ActionsService } from '../services/actions.service.js';
import { ComplementsService } from '../services/complements.service.js';
import { ExecuteurOutilsService } from '../services/executeur-outils.service.js';
import { OutilsReferentiels } from './referentiels.outils.js';

/** Les 15 actions, avec les vraies opérations de l'API, sur le schéma réel. */
const DOSSIER = join(process.cwd(), 'prisma', 'migrations');
const avec = (...permissions: string[]): UtilisateurAuthentifie => ({
  id: 7, keycloakId: null, email: null, nom: 'U', actif: true, roles: [], groupes: [], permissions,
});
const admin = avec(...CODES_PERMISSIONS);

let db: PGlite;
let prisma: PrismaClient;
let executeur: ExecuteurOutilsService;
let complements: ComplementsService;
let actions: ActionsService;
let conversationId: string;
const journal = vi.fn();

beforeAll(async () => {
  db = new PGlite({ extensions: { btree_gist } });
  for (const migration of readdirSync(DOSSIER).filter((nom) => !nom.endsWith('.toml')).sort()) {
    await db.exec(readFileSync(join(DOSSIER, migration, 'migration.sql'), 'utf8'));
  }
  await db.exec(`SET TIME ZONE 'UTC'; INSERT INTO utilisateur.utilisateur (id, nom) VALUES (7, 'U')`);
  prisma = new PrismaClient({ adapter: new PrismaPGlite(db) });
  const p = prisma as unknown as PrismaService;
  const n = new NotificationService(p, { declencher: () => undefined } as never);
  const [lieux, prestations, agents, categories, types] = [
    new LocationRepository(p), new PrestationRepository(p), new AgentRepository(p), new AgentCategoryRepository(p), new ProviderCategoryRepository(p),
  ];
  const [structures, agences, directions, services] = [
    new StructureOrganisationnelleRepository(p), new AgenceRepository(p), new DirectionRepository(p), new ServiceRepository(p),
  ];
  const referentiels = new OutilsReferentiels(
    new ReadLieuUseCase(lieux), new SaveLieuUseCase(lieux, n), new UpdateLieuUseCase(lieux, n),
    new ReadPrestationUseCase(prestations), new SavePrestationUseCase(prestations, n), new UpdatePrestationUseCase(prestations, n),
    new ReadAgentCategoryUseCase(categories), new SaveAgentCategoryUseCase(categories, n), new UpdateAgentCategoryUseCase(categories, n),
    new ReadProviderCategoryUseCase(types), new SaveProviderCategoryUseCase(types, n), new UpdateProviderCategoryUseCase(types, n),
    new ReadAllAgencesUseCase(agences), new CreateAgenceUseCase(p, structures, agences, n), new UpdateAgenceUseCase(agences, n),
    new ReadAllDirectionsUseCase(directions), new CreateDirectionUseCase(p, structures, directions, n), new UpdateDirectionUseCase(directions, n),
    new ReadServiceUseCase(services), new CreateServiceUseCase(services, n), new UpdateServiceUseCase(p, services, agents, n),
  );
  executeur = new ExecuteurOutilsService(referentiels.outils);
  complements = new ComplementsService(executeur);
  actions = new ActionsService(p, executeur, { setAction: journal } as never);
  conversationId = (await prisma.conversationAssistant.create({ data: { utilisateurId: 7, titre: 'x' } })).id;
}, 60_000);

afterAll(async () => {
  await prisma?.$disconnect();
  await db?.close();
});

const outil = (nom: string, qui = admin) => executeur.trouver(nom, qui) as OutilAction<never>;
const proposer = async (nom: string, valeurs: Valeurs) =>
  actions.proposer(outil(nom), await complements.verifier(outil(nom), garderValeurs(valeurs), admin), conversationId, admin);
const faire = async (nom: string, valeurs: Valeurs) => actions.confirmer((await proposer(nom, valeurs)).id, admin);
const refus = (nom: string, valeurs: Valeurs) =>
  complements.verifier(outil(nom), garderValeurs(valeurs), admin).then(() => null, (e: { champs?: object }) => e.champs);
const lister = async (liste: string) => {
  const lecture = executeur.trouver('lister_referentiel', admin) as OutilConsultation<never>;
  return ((await lecture.executer(await executeur.valider(lecture, { liste }, admin), { utilisateur: admin })) as { elements: object[] }).elements;
};

describe('Créer puis renommer', () => {
  // [liste, création, valeurs, renommage, élément, nouvelle valeur, lu ensuite]
  it.each([
    ['lieux', 'creer_lieu', { nom: '  ESSAI   Ville ' }, 'modifier_lieu', { lieu: 'essai ville', nom: 'ESSAI Bourg' }, { nom: 'ESSAI Bourg' }],
    ['prestations', 'creer_prestation', { nom: 'ESSAI Soin' }, 'modifier_prestation', { prestation: 'ESSAI Soin', nom: 'ESSAI Cure' }, { nom: 'ESSAI Cure', nombrePrestataires: 0 }],
    ['categories_agents', 'creer_categorie_agent', { codeCategory: 'E1' }, 'modifier_categorie_agent', { categorieAgent: 'E1', codeCategory: 'E2' }, { code: 'E2' }],
    ['categories_prestataires', 'creer_categorie_prestataire', { nom: 'ESSAI Type' }, 'modifier_categorie_prestataire', { categoriePrestataire: 'ESSAI Type', nom: 'ESSAI Genre' }, { nom: 'ESSAI Genre' }],
    ['agences', 'creer_agence', { codeAgence: 'AG-E', nomAgence: 'ESSAI Agence' }, 'modifier_agence', { agence: 'ESSAI Agence', nomAgence: 'ESSAI Bureau' }, { code: 'AG-E', nom: 'ESSAI Bureau' }],
    ['directions', 'creer_direction', { codeDirection: 'D-E', nomDirection: 'ESSAI Direction' }, 'modifier_direction', { direction: 'D-E', nomDirection: 'ESSAI Pôle' }, { code: 'D-E', nom: 'ESSAI Pôle', services: 0 }],
    ['services', 'creer_service', { codeService: 'S-E', nomService: 'ESSAI Service', codeDirection: 'ESSAI Pôle' }, 'renommer_service', { service: 'S-E', nomService: 'ESSAI Équipe' }, { code: 'S-E', nom: 'ESSAI Équipe', direction: 'D-E' }],
  ])('%s', async (liste, creer, valeurs, renommer, changement, lu) => {
    expect(await proposer(creer, valeurs)).toMatchObject({ statut: 'EN_ATTENTE' });
    expect((await lister(liste)).filter((e) => JSON.stringify(e).includes('ESSAI') || JSON.stringify(e).includes('E1'))).toEqual([]); // rien avant le clic

    expect(await faire(creer, valeurs)).toMatchObject({ statut: 'EXECUTEE', resultat: expect.stringMatching(/^C’est fait : .* est ajoutée?\.$/) });
    expect(journal).toHaveBeenLastCalledWith(`${outil(creer).libelleJournal} (assistant)`);
    const carte = await proposer(renommer, changement);
    expect(carte.lignes[0].avant).toBeTruthy();
    expect(await actions.confirmer(carte.id, admin)).toMatchObject({ statut: 'EXECUTEE', resultat: expect.stringContaining('s’appelle maintenant') });
    expect(await lister(liste)).toContainEqual(lu);
  });
});

it('rattache un service à une autre direction, avec ses agents', async () => {
  await faire('creer_direction', { codeDirection: 'D-F', nomDirection: 'ESSAI Autre' });
  const carte = await proposer('rattacher_service', { service: 'ESSAI Équipe', codeDirection: 'D-F' });
  expect(carte.lignes).toEqual([
    { champ: 'Direction', avant: 'ESSAI Pôle (D-E)', apres: 'ESSAI Autre (D-F)' },
    { champ: 'À savoir', apres: 'Les agents du service changent aussi de direction' },
  ]);
  expect(await actions.confirmer(carte.id, admin)).toMatchObject({ statut: 'EXECUTEE' });
  expect(await lister('services')).toContainEqual({ code: 'S-E', nom: 'ESSAI Équipe', direction: 'D-F' });
  expect(await refus('rattacher_service', { service: 'S-E', codeDirection: 'D-F' })).toEqual({ codeDirection: 'Le service est déjà dans cette direction.' });
});

describe('Refus avant la carte', () => {
  it('signale un doublon selon la règle de la base, pas plus', async () => {
    expect(await refus('creer_lieu', { nom: 'essai BOURG' })).toEqual({ nom: '« ESSAI Bourg » existe déjà.' });
    expect(await refus('creer_prestation', { nom: 'éssai-cure' })).toEqual({ nom: '« ESSAI Cure » existe déjà.' });
    expect(await refus('creer_categorie_agent', { codeCategory: 'e2' })).toBeNull(); // la casse distingue les codes
    expect(await refus('creer_agence', { codeAgence: 'D-E', nomAgence: 'X' })).toEqual({ codeAgence: 'Le code « D-E » est déjà utilisé.' });
    expect(await refus('creer_direction', { codeDirection: 'D-G', nomDirection: 'ESSAI Pôle' })).toBeNull();
  });

  it('applique les règles de l’API et demande ce qui manque', async () => {
    expect(await refus('creer_prestation', { nom: '???' })).toEqual({ nom: 'Le nom doit contenir au moins une lettre ou un chiffre.' });
    expect(await refus('creer_service', { codeService: 'S-X', codeDirection: 'Inconnue' })).toEqual({
      nomService: 'Écrivez une réponse.', codeDirection: '« Inconnue » n’est pas dans la liste.',
    });
    expect(await refus('modifier_lieu', { lieu: 'ESSAI Bourg', nom: 'ESSAI Bourg' })).toEqual({ nom: 'C’est déjà le nom actuel.' });
    expect(await refus('modifier_lieu', { lieu: 'ESSAI Bourg', nom: 'Essai bourg' })).toBeNull(); // changer la casse est permis
  });

  it('fait choisir entre deux éléments de même nom', async () => {
    await faire('creer_service', { codeService: 'S-1', nomService: 'ESSAI Double', codeDirection: 'D-E' });
    await faire('creer_service', { codeService: 'S-2', nomService: 'ESSAI Double', codeDirection: 'D-F' });
    const { demandes, champs } = await complements.demander(outil('renommer_service'), { service: 'ESSAI Double', nomService: 'X' }, [], admin);
    expect(demandes).toEqual(['service']);
    expect(champs[0].options).toContainEqual({ valeur: 'S-2', libelle: 'ESSAI Double (S-2)' });
  });
});

it('ne fait rien si la fiche a changé entre la carte et le clic', async () => {
  const carte = await proposer('modifier_lieu', { lieu: 'ESSAI Bourg', nom: 'ESSAI Port' });
  await prisma.lieu.updateMany({ where: { nom: 'ESSAI Bourg' }, data: { updatedAt: new Date(Date.now() + 1000) } });
  expect(await actions.confirmer(carte.id, admin)).toMatchObject({ statut: 'ECHOUEE', resultat: expect.stringContaining('Rien n’a été fait') });
  expect(await lister('lieux')).toContainEqual({ nom: 'ESSAI Bourg' });
});

it('exige le droit d’agir et celui de consulter, pour chaque action et chaque liste', async () => {
  const toutes = executeur.repartir(admin).map((o) => o.outil).filter((o) => o.genre === 'action');
  expect(toutes).toHaveLength(15);
  for (const { nom, permissions, consulte } of toutes) {
    const exiges = [...permissions, ...consulte];
    expect(exiges).toHaveLength(2);
    expect(outil(nom, avec(...exiges)).nom).toBe(nom);
    for (const absent of exiges) expect(() => outil(nom, avec(...CODES_PERMISSIONS.filter((code) => code !== absent)))).toThrow('un droit que vous n’avez pas');
  }
  const lecture = executeur.trouver('lister_referentiel', admin);
  await expect(executeur.valider(lecture, { liste: 'agences' }, avec(PERMISSIONS.lieux.lire))).rejects.toThrow('un droit que vous n’avez pas');
  await expect(executeur.valider(lecture, { liste: 'lieux' }, avec(PERMISSIONS.lieux.lire))).resolves.toBeDefined();
});
