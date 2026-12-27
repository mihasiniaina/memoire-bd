import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { MockInstance } from 'vitest';
import { PrismaPGlite } from 'pglite-prisma-adapter';
import { PrismaClient } from '../../../generated/prisma/client.js';
import { createAuditExtension } from '../../../infrastructure/audit/audit.extension.js';
import { createSoftDeleteExtension } from '../../../infrastructure/prisma/extension/soft-delete.extension.js';
import type { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { AgentCategoryRepository } from '../../agent-category/repositories/agent-category.repository.js';
import { FamilleAgentRepository } from '../../agent-family/repositories/agent-family.repository.js';
import { ConjointRepository } from '../../agent-family/repositories/conjoint.repository.js';
import { EnfantRepository } from '../../agent-family/repositories/enfant.repository.js';
import { SaveConjointUseCase } from '../../agent-family/use-cases/conjoint.save.js';
import { UpdateConjointUseCase } from '../../agent-family/use-cases/conjoint.update.js';
import { SaveEnfantUseCase } from '../../agent-family/use-cases/enfant.save.js';
import { UpdateEnfantUseCase } from '../../agent-family/use-cases/enfant.update.js';
import { AgentRepository } from '../../agent/repositories/agent.repository.js';
import { RetireAgentUseCase } from '../../agent/use-cases/agent.retire.js';
import { SaveAgentUseCase } from '../../agent/use-cases/agent.save.js';
import { UpdateAgentUseCase } from '../../agent/use-cases/agent.update.js';
import type { UtilisateurAuthentifie } from '../../auth/auth.types.js';
import { BeneficiaryRepository } from '../../beneficiary/repositories/beneficiary.repository.js';
import { NotificationService } from '../../notification/notification.service.js';
import { AgenceRepository } from '../../organizational-structure/repositories/agence.repository.js';
import { DirectionRepository } from '../../organizational-structure/repositories/direction.repository.js';
import { PersonneRepository } from '../../personne/repositories/personne.repository.js';
import { CODES_PERMISSIONS } from '../../securite/permissions/permission-codes.js';
import { garderValeurs } from '../domain/complement.js';
import { lireType } from '../domain/fichier.js';
import type { OutilAction, OutilConsultation } from '../domain/outil.js';
import { ActionsService } from '../services/actions.service.js';
import { ComplementsService } from '../services/complements.service.js';
import { ExecuteurOutilsService } from '../services/executeur-outils.service.js';
import { OutilsAgents } from './agents.outils.js';
import { OutilsConsultation } from './consultation.outils.js';

/** Les dix actions, avec les vraies opérations de l'API, sur le schéma réel. Seul le disque est simulé. */
const DOSSIER = join(process.cwd(), 'prisma', 'migrations');
const avec = (...permissions: string[]): UtilisateurAuthentifie => ({
  id: 7, keycloakId: null, email: null, nom: 'U', actif: true, roles: [], groupes: [], permissions,
});
const admin = avec(...CODES_PERMISSIONS);
const image = { buffer: Buffer.from('\x89PNG\r\n\x1a\nessai', 'latin1') };

let db: PGlite;
let prisma: PrismaClient;
let executeur: ExecuteurOutilsService;
let complements: ComplementsService;
let actions: ActionsService;
let modification: UpdateAgentUseCase;
let conversationId: string;
let notifier: MockInstance<NotificationService['enregistrer']>;
const journal = vi.fn();
/** Images présentes dans le stockage. */
const disque = new Set<string>();
let fichiers = 0;

beforeAll(async () => {
  db = new PGlite({ extensions: { btree_gist } });
  for (const migration of readdirSync(DOSSIER).filter((nom) => !nom.endsWith('.toml')).sort()) {
    await db.exec(readFileSync(join(DOSSIER, migration, 'migration.sql'), 'utf8'));
  }
  await db.exec(`SET TIME ZONE 'UTC'; INSERT INTO utilisateur.utilisateur (id, nom) VALUES (7, 'U');`);
  // Le masquage seul : les gardes d'écriture demandent une seconde connexion, que PGlite n'a pas.
  prisma = createSoftDeleteExtension(createAuditExtension(new PrismaClient({ adapter: new PrismaPGlite(db) }), () => 7), { operations: ['find'], models: ['Agent'] }) as never;
  const p = prisma as unknown as PrismaService;
  const n = new NotificationService(p, { declencher: () => undefined } as never);
  const stockage = {
    saveImage: async ({ mimetype }: { mimetype: string }) => { const chemin = `${++fichiers}.${mimetype.slice(6)}`; disque.add(chemin); return chemin; },
    deleteImage: async (chemin: string) => void disque.delete(chemin),
  } as never;
  const absent = null as never;
  const audit = { creation: () => ({ createdBy: 7, updatedBy: 7 }), modification: () => ({ updatedBy: 7 }) } as never;
  notifier = vi.spyOn(n, 'enregistrer');
  const [agents, personnes, beneficiaires, conjoints, enfants] = [
    new AgentRepository(p), new PersonneRepository(p), new BeneficiaryRepository(p), new ConjointRepository(p, audit), new EnfantRepository(p, audit),
  ];
  const [agences, directions] = [new AgenceRepository(p), new DirectionRepository(p)];
  await prisma.structureOrganisationnelle.createMany({
    data: [['AG1', 'AGENCE'], ['AG2', 'AGENCE'], ['DRH', 'DIRECTION'], ['DSI', 'DIRECTION']].map(([id, structureOrganisationnelleType]) => ({ id, structureOrganisationnelleType })) as never,
  });
  await agences.create({ codeAgence: 'AG1', nomAgence: 'Agence Nord' });
  await agences.create({ codeAgence: 'AG2', nomAgence: 'Agence Sud' });
  await directions.create({ codeDirection: 'DRH', nom: 'Ressources humaines' });
  await directions.create({ codeDirection: 'DSI', nom: 'Informatique' });
  await prisma.service.createMany({
    data: [
      { codeService: 'PAIE', nom: 'Paie', codeDirection: 'DRH' }, { codeService: 'RESEAU', nom: 'Réseau', codeDirection: 'DSI' },
    ] as never,
  });
  await prisma.categorieAgent.create({ data: { codeCategory: 'C1' } });
  modification = new UpdateAgentUseCase(p, personnes, agents, stockage, n);
  executeur = new ExecuteurOutilsService([
    ...new OutilsConsultation(beneficiaires, absent, absent, absent, absent, absent, absent, absent).outils,
    ...new OutilsAgents(
      beneficiaires, agents, new FamilleAgentRepository(p), agences as never, { findAll: () => directions.findAllWithServices() } as never,
      new AgentCategoryRepository(p) as never, new SaveAgentUseCase(p, personnes, agents, beneficiaires, n), modification, new RetireAgentUseCase(p, agents, n),
      new SaveConjointUseCase(p, personnes, conjoints, beneficiaires, n), new UpdateConjointUseCase(p, personnes, conjoints, stockage, n),
      new SaveEnfantUseCase(p, personnes, enfants, beneficiaires, n), new UpdateEnfantUseCase(p, personnes, enfants, stockage, n), stockage,
    ).outils,
  ]);
  complements = new ComplementsService(executeur);
  actions = new ActionsService(p, executeur, { setAction: journal } as never);
  conversationId = (await prisma.conversationAssistant.create({ data: { utilisateurId: 7, titre: 'x' } })).id;
  await creer({ nom: 'Rabe', prenom: 'Jean', matricule: '101' });
}, 60_000);

afterAll(async () => {
  await prisma?.$disconnect();
  await db?.close();
});

const outil = (nom: string, qui = admin) => executeur.trouver(nom, qui) as OutilAction<never>;
const demander = (nom: string, valeurs: object, qui = admin) => complements.demander(outil(nom, qui), garderValeurs(valeurs, outil(nom)), [], qui);
const verifier = (nom: string, valeurs: object, qui = admin) => complements.verifier(outil(nom, qui), garderValeurs(valeurs, outil(nom)), qui);
const refus = (nom: string, valeurs: object) => verifier(nom, valeurs).then(() => null, (e: { champs?: object }) => e.champs);
const proposer = async (nom: string, valeurs: object) => actions.proposer(outil(nom), await verifier(nom, valeurs), conversationId, admin);
const faire = async (nom: string, valeurs: object, fichier?: { buffer: Buffer }) => {
  const carte = await proposer(nom, valeurs);
  const { statut, resultat } = await actions.confirmer(carte.id, admin, fichier);
  expect([statut, resultat]).toEqual(['EXECUTEE', expect.stringContaining('C’est fait')]);
  return carte;
};
const lignes = ({ lignes: l }: { lignes: { champ: string; avant?: string | null; apres: string | null }[] }) =>
  Object.fromEntries(l.map(({ champ, avant, apres }) => [champ, avant === undefined ? apres : [avant, apres]]));

const agent = (plus: object = {}) => ({
  nom: 'Rasoa', prenom: 'Marie', sexe: 'FEMININ', dateNaissance: '1990-02-10', dateEntree: '2020-01-06', matricule: '900',
  backOfficeFrontOffice: 'DIRECTION', structureID: 'DRH', codeService: 'PAIE', fonction: 'Comptable', statutPEC: 'AGENT', ...plus,
});
const creer = (plus: object = {}) => faire('creer_agent', agent(plus), image);
const lireAgent = (matricule: number) => prisma.agent.findUniqueOrThrow({ where: { matricule } });
const idp = (matricule: number, code = 'AGT01') => `${matricule}${code}`;

describe('Créer un agent', () => {
  it('propose le prochain matricule et demande le reste en trois groupes', async () => {
    const complement = await demander('creer_agent', { nom: 'Rasoa' });
    expect(complement.valeurs).toEqual({ nom: 'Rasoa', matricule: '102' });
    expect(complement.demandes).not.toContain('matricule');
    expect([...new Set(complement.champs.map(({ groupe }) => groupe))]).toEqual(['Identité', 'Affectation', 'Situation']);
    expect(complement.champs.find(({ nom }) => nom === 'codeService')).toMatchObject({ depend: 'structureID', options: [{ valeur: 'RESEAU', pour: 'DSI' }, { valeur: 'PAIE', pour: 'DRH' }] });
  });

  it('déduit la direction et l’affectation du service dit', async () => {
    expect(await demander('creer_agent', { codeService: 'paie' })).toMatchObject({
      valeurs: { codeService: 'PAIE', structureID: 'DRH', backOfficeFrontOffice: 'DIRECTION' },
      libelles: { structureID: 'Ressources humaines (DRH)', backOfficeFrontOffice: 'Direction' },
    });
    // La direction dite n'existe pas : elle est redemandée, pas remplacée par une autre.
    expect((await demander('creer_agent', { codeService: 'paie', structureID: 'Ailleurs' })).demandes).toContain('structureID');
  });

  it('refuse un matricule pris, zéro ou texte, et des dates impossibles', async () => {
    expect(await refus('creer_agent', agent({ matricule: '0101' }))).toEqual({ matricule: 'Ce matricule est déjà celui de Rabe Jean.' });
    expect(await refus('creer_agent', agent({ matricule: '0' }))).toEqual({ matricule: 'Le matricule doit être un entier positif.' });
    expect(await refus('creer_agent', agent({ matricule: 'A12' }))).toEqual({ matricule: 'Le matricule doit être un entier positif.' });
    expect(await refus('creer_agent', agent({ dateEntree: '1980-01-01' }))).toEqual({ dateEntree: 'Choisissez une date après la naissance, le 10/02/1990.' });
    expect(await refus('creer_agent', agent({ dateNaissance: '1890-01-01' }))).toMatchObject({ dateNaissance: expect.stringContaining('entre le 01/01/1900') });
  });

  it('refuse le service d’une autre direction, et ne garde ni service en agence ni fonction pour un retraité', async () => {
    expect(await refus('creer_agent', agent({ codeService: 'RESEAU' }))).toEqual({ codeService: '« Réseau (RESEAU) » ne va pas avec « Ressources humaines (DRH) ».' });
    expect(await refus('creer_agent', agent({ backOfficeFrontOffice: 'AGENCE' }))).toMatchObject({ structureID: expect.stringContaining('ne va pas avec « Agence »') });
    const enAgence = await verifier('creer_agent', agent({ backOfficeFrontOffice: 'AGENCE', structureID: 'AG1' }));
    expect(enAgence.valeurs).not.toHaveProperty('codeService');
    const retraite = await verifier('creer_agent', agent({ backOfficeFrontOffice: 'RETRAITE' }));
    expect(retraite.valeurs).not.toHaveProperty('fonction');
    expect(retraite.valeurs).not.toHaveProperty('structureID');
    expect((await demander('creer_agent', { backOfficeFrontOffice: 'Retraité' })).demandes).not.toEqual(expect.arrayContaining(['structureID']));
  });

  it('crée avec l’image, le bénéficiaire et les traces habituelles', async () => {
    const carte = await proposer('creer_agent', agent({ matricule: '110', codeService: undefined }));
    expect(carte).toMatchObject({ titre: 'Créer l’agent Rasoa Marie (110)', fichier: { type: 'image', libelle: 'Carte professionnelle', tailleMax: 2 * 1024 * 1024 } });
    expect(lignes(carte)).toEqual({
      Sexe: 'Féminin', 'Date de naissance': '10/02/1990', 'Date d’entrée': '06/01/2020', Affectation: 'Ressources humaines (DRH)', Service: 'Aucun',
      Fonction: 'Comptable', 'Statut PEC': 'Agent', Catégorie: 'Aucune',
    });
    expect(await actions.confirmer(carte.id, admin, image)).toMatchObject({
      statut: 'EXECUTEE', resultat: 'C’est fait : l’agent Rasoa Marie (110) est créé, avec sa carte professionnelle.',
    });
    expect(journal).toHaveBeenLastCalledWith('Création d’un agent (assistant)');
    const cree = await lireAgent(110);
    expect(cree).toMatchObject({ structureID: 'DRH', serviceID: null, carteProfessionnellePath: `${fichiers}.png` });
    expect(await prisma.beneficiaire.findUnique({ where: { id: cree.id } })).toMatchObject({ idp: '110AGT01' });
    expect(notifier).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'AGENT_CREE', ressourceId: '110' }), expect.anything());
  });

  it('crée un retraité, sans structure ni fonction', async () => {
    const carte = await faire('creer_agent', agent({ matricule: '111', nom: 'Vieux', backOfficeFrontOffice: 'RETRAITE' }), image);
    expect(lignes(carte)).toMatchObject({ Affectation: 'Retraité' });
    expect(lignes(carte)).not.toHaveProperty('Fonction');
    expect(await lireAgent(111)).toMatchObject({ agentType: 'AGENT_RETRAITE', structureID: null, fonction: null });
  });

  it('signale un homonyme né le même jour', async () => {
    const carte = await proposer('creer_agent', agent({ nom: 'RASOA', prenom: 'marie', matricule: '112' }));
    expect(lignes(carte)['À savoir']).toContain('existe déjà : matricule 110');
    const autre = await proposer('creer_agent', agent({ dateNaissance: '1991-02-10', matricule: '112' }));
    expect(lignes(autre)).not.toHaveProperty('À savoir');
  });

  it('garde la carte utilisable tant que l’image manque, est fausse ou trop lourde', async () => {
    const carte = await proposer('creer_agent', agent({ matricule: '113' }));
    const avant = [...disque];
    await expect(actions.confirmer(carte.id, admin)).rejects.toThrow('Choisissez l’image pour confirmer.');
    await expect(actions.confirmer(carte.id, admin, { buffer: Buffer.from('%PDF-1.4') })).rejects.toThrow('n’est pas une image PNG, JPEG ou WebP');
    await expect(actions.confirmer(carte.id, admin, { buffer: Buffer.concat([image.buffer, Buffer.alloc(2 * 1024 * 1024)]) })).rejects.toThrow('dépasse 2 Mo');
    expect([...disque]).toEqual(avant);
    expect(await actions.annuler(carte.id, admin)).toMatchObject({ statut: 'ANNULEE' });
  });

  it('ne garde aucune image si le matricule est pris entre-temps', async () => {
    const carte = await proposer('creer_agent', agent({ matricule: '114', nom: 'Second' }));
    await creer({ matricule: '114', nom: 'Premier' });
    const avant = [...disque];
    expect(await actions.confirmer(carte.id, admin, image)).toMatchObject({ statut: 'ECHOUEE', resultat: 'Ce matricule est déjà celui de Premier Marie.' });
    // Refus de la base elle-même : l'image déjà écrite est retirée.
    const action = outil('creer_agent');
    const arguments_ = await executeur.valider(action, agent({ matricule: '114' }), admin);
    await expect(action.executer(arguments_, { utilisateur: admin, fichier: { ...image, mimetype: 'image/png' } })).rejects.toThrow();
    expect([...disque]).toEqual(avant);
  });
});

it('tient compte des agents masqués par une demande de suppression', async () => {
  await db.exec(`INSERT INTO identifiant.personnes (id, nom, prenom, dt_naissance, sexe) VALUES (9000, 'Masque', 'X', '1980-01-01', 'masculin');
    INSERT INTO personnel.agents (id, matricule, carte_professionnelle_path, dt_entree, statut_pec, agent_type, "suppressionStatut") VALUES (9000, 950, 'x.png', '2000-01-01', 'agent', 'agent_retraite', 'en_attente');`);
  expect((await demander('creer_agent', {})).valeurs).toEqual({ matricule: '951' });
  expect(await refus('creer_agent', agent({ matricule: '950' }))).toEqual({ matricule: 'Ce matricule est déjà pris par un agent en attente de suppression ou supprimé.' });
});

describe('Modifier un agent', () => {
  it('passe en agence : la carte annonce le service retiré, et il l’est (E41)', async () => {
    await creer({ matricule: '120', nom: 'Muté' });
    const compris = await demander('modifier_agent', { agent: '120', structureID: 'agence nord' });
    expect(compris).toMatchObject({ demandes: [], valeurs: { agent: idp(120), structureID: 'AG1', backOfficeFrontOffice: 'AGENCE' } });
    const carte = await actions.proposer(outil('modifier_agent'), compris, conversationId, admin);
    expect(carte.titre).toBe('Modifier l’agent Muté Marie (120)');
    expect(lignes(carte)).toEqual({
      Affectation: ['Ressources humaines (DRH)', 'Agence Nord (AG1)'], Service: ['Paie (PAIE)', 'Aucun'], 'Fonction gardée': 'Comptable',
      'À savoir': 'Une agence n’a pas de service : le service actuel sera retiré.',
    });
    expect(await actions.confirmer(carte.id, admin)).toMatchObject({ statut: 'EXECUTEE' });
    expect(journal).toHaveBeenLastCalledWith('Modification d’un agent (assistant)');
    expect(await lireAgent(120)).toMatchObject({ structureID: 'AG1', serviceID: null, fonction: 'Comptable' });
  });

  it('change de direction : sans nouveau service, l’ancien est retiré ; sinon il est remplacé', async () => {
    await creer({ matricule: '121', nom: 'Bouge' });
    const carte = await faire('modifier_agent', { agent: idp(121), structureID: 'DSI' });
    expect(lignes(carte)['À savoir']).toContain('dépend de l’ancienne direction');
    expect(await lireAgent(121)).toMatchObject({ structureID: 'DSI', serviceID: null });
    await faire('modifier_agent', { agent: idp(121), backOfficeFrontOffice: 'DIRECTION', structureID: 'DRH', codeService: 'PAIE' });
    expect(await lireAgent(121)).toMatchObject({ structureID: 'DRH', serviceID: 'PAIE' });
  });

  it('ne montre pas comme changé ce qui est déduit et déjà vrai', async () => {
    await creer({ matricule: '122', nom: 'Reste', codeService: undefined });
    expect((await demander('modifier_agent', { agent: '122', codeService: 'Paie' })).valeurs).toEqual({ agent: idp(122), codeService: 'PAIE' });
    expect(await refus('modifier_agent', { agent: idp(122), codeService: 'RESEAU' })).toEqual({ codeService: 'Choisissez un service de cette direction.' });
    expect(await refus('modifier_agent', { agent: idp(122), nom: 'Reste' })).toEqual({ nom: 'C’est déjà la valeur actuelle.' });
  });

  it('reconnaît une agence sans le mot « agence », mais pas un morceau de mot', async () => {
    expect((await demander('modifier_agent', { agent: '122', structureID: 'Sud' })).valeurs).toMatchObject({ structureID: 'AG2', backOfficeFrontOffice: 'AGENCE' });
    expect((await demander('modifier_agent', { agent: '122', structureID: 'umaines' })).erreurs).toEqual({ structureID: '« umaines » n’est pas dans la liste.' });
  });

  it('demande l’agence quand seule l’affectation est dite', async () => {
    expect(await demander('modifier_agent', { agent: '122', backOfficeFrontOffice: 'agence' })).toMatchObject({
      demandes: ['structureID'], erreurs: { structureID: 'Choisissez l’agence.' }, actuels: { structureID: 'Ressources humaines (DRH)', codeService: '' },
    });
  });

  it('demande ce qui change, puis l’écrit', async () => {
    const vide = await demander('modifier_agent', { agent: 'Reste Marie' });
    expect(vide.demandes).toHaveLength(12);
    const carte = await faire('modifier_agent', { agent: idp(122), nom: 'Restée', categorieID: 'C1', statutPEC: 'CHEF_SERVICE' });
    expect(lignes(carte)).toEqual({ Nom: ['Reste', 'Restée'], 'Statut PEC': ['Agent', 'Chef de service'], Catégorie: ['Aucune', 'C1'] });
  });

  it('ne fait rien si la fiche a changé depuis la carte', async () => {
    const carte = await proposer('modifier_agent', { agent: idp(122), fonction: 'Chef' });
    await modification.updatePartial({ matricule: 122, observationMatricule: 'Autre personne' });
    expect(await actions.confirmer(carte.id, admin)).toMatchObject({ statut: 'ECHOUEE', resultat: expect.stringContaining('Les données ont changé') });
  });
});

describe('Retraite', () => {
  it('efface structure, service et fonction, une seule fois', async () => {
    await creer({ matricule: '130', nom: 'Ancien' });
    const carte = await proposer('mettre_a_la_retraite', { agent: idp(130) });
    expect(lignes(carte)).toEqual({
      Situation: ['En activité', 'Retraité'], Structure: ['Ressources humaines (DRH)', 'Aucune'], Service: ['Paie (PAIE)', 'Aucun'], Fonction: ['Comptable', 'Aucune'],
      'À savoir': expect.stringContaining('remettre en activité'),
    });
    expect(await actions.confirmer(carte.id, admin)).toMatchObject({ statut: 'EXECUTEE', resultat: 'C’est fait : Ancien Marie (130) est à la retraite.' });
    expect(await lireAgent(130)).toMatchObject({ agentType: 'AGENT_RETRAITE', structureID: null, serviceID: null, fonction: null });
    expect(await refus('mettre_a_la_retraite', { agent: idp(130) })).toEqual({ agent: 'Ancien Marie (130) est déjà à la retraite. Choisissez un autre agent.' });
    expect((await demander('mettre_a_la_retraite', { agent: '130' })).erreurs).toHaveProperty('agent');
  });

  it('ne passe jamais par une modification', async () => {
    expect(await refus('modifier_agent', { agent: idp(122), backOfficeFrontOffice: 'RETRAITE' })).toEqual({ backOfficeFrontOffice: '« RETRAITE » n’est pas dans la liste.' });
  });

  it('remet en activité avec une structure et une fonction', async () => {
    expect(await refus('modifier_agent', { agent: idp(130), fonction: 'Conseil' })).toMatchObject({ backOfficeFrontOffice: expect.stringContaining('est à la retraite') });
    expect(await refus('modifier_agent', { agent: idp(130), backOfficeFrontOffice: 'AGENCE', structureID: 'AG2' })).toEqual({ fonction: 'Indiquez la fonction.' });
    const carte = await faire('modifier_agent', { agent: idp(130), backOfficeFrontOffice: 'AGENCE', structureID: 'AG2', fonction: 'Conseil' });
    expect(lignes(carte)).toEqual({ Affectation: ['Retraité', 'Agence Sud (AG2)'], Fonction: ['Aucune', 'Conseil'] });
    expect(await lireAgent(130)).toMatchObject({ agentType: 'AGENT_ACTIF', structureID: 'AG2' });
  });
});

describe('Famille', () => {
  const personne = (plus: object = {}) => ({ agent: idp(101), nom: 'Exemple', prenom: 'Claire', sexe: 'FEMININ', dateNaissance: '1990-02-10', ...plus });
  const membres = () => prisma.familleAgent.findMany({ where: { agentMatricule: 101 }, include: { personne: true, conjoint: true, enfant: true }, orderBy: { id: 'asc' } });

  it('ajoute plusieurs conjoints sans remarque, et un enfant', async () => {
    const premier = await faire('ajouter_conjoint', personne(), image);
    expect(premier).toMatchObject({ titre: 'Ajouter le conjoint Exemple Claire', fichier: { libelle: 'Carte sociale', type: 'image' } });
    expect(journal).toHaveBeenLastCalledWith('Ajout d’un conjoint (assistant)');
    const second = await faire('ajouter_conjoint', personne({ prenom: 'Anne' }), image);
    expect(lignes(second)).toEqual({ Agent: 'Rabe Jean (101)', Sexe: 'Féminin', 'Date de naissance': '10/02/1990' });
    // « Garçon » est le mot que l'utilisateur écrit, et que le modèle répète.
    const enfant = await faire('ajouter_enfant', personne({ nom: 'Rabe', prenom: 'Paul', sexe: 'Garçon', dateNaissance: '2018-08-20' }), image);
    expect(lignes(enfant)).toMatchObject({ Sexe: 'Masculin' });
    expect(journal).toHaveBeenLastCalledWith('Ajout d’un enfant (assistant)');
    expect((await membres()).map(({ conjoint, enfant }) => [conjoint?.numConjoint, enfant?.numEnfant])).toEqual([[1, undefined], [2, undefined], [undefined, 1]]);
  });

  it('signale la même personne, et refuse une carte devenue fausse', async () => {
    const carte = await proposer('ajouter_enfant', personne({ prenom: 'claire' }));
    expect(lignes(carte)['À savoir']).toBe('Cette personne est déjà dans la famille, comme conjoint. Vérifiez avant de confirmer.');
    const deux = { nom: 'Rabe', prenom: 'Lina', dateNaissance: '2021-11-03' };
    const [un, autre] = [await proposer('ajouter_enfant', personne(deux)), await proposer('ajouter_enfant', personne(deux))];
    expect(await actions.confirmer(un.id, admin, image)).toMatchObject({ statut: 'EXECUTEE' });
    const avant = [...disque];
    expect(await actions.confirmer(autre.id, admin, image)).toMatchObject({ statut: 'ECHOUEE' });
    expect([...disque]).toEqual(avant);
  });

  it('modifie l’identité', async () => {
    const carte = await faire('modifier_conjoint', { personne: idp(101, 'CJT02'), dateNaissance: '1991-03-04' });
    expect(lignes(carte)).toEqual({ Personne: 'Exemple Anne, conjoint de Rabe Jean (101)', 'Date de naissance': ['10/02/1990', '04/03/1991'] });
    await faire('modifier_enfant', { personne: idp(101, 'EFT01'), prenom: 'Pauline', sexe: 'FEMININ' });
    expect(journal).toHaveBeenLastCalledWith('Modification d’un enfant (assistant)');
    expect((await demander('modifier_enfant', { personne: idp(101, 'EFT01') })).actuels).toEqual({ nom: 'Rabe', prenom: 'Pauline', sexe: 'Féminin', dateNaissance: '20/08/2018' });
  });

  it('identifie la bonne personne : lien de famille, matricule, homonymes', async () => {
    // Un seul agent porte ce matricule, mais deux conjoints : l'utilisateur choisit.
    expect((await demander('mettre_a_la_retraite', { agent: '101' })).valeurs).toEqual({ agent: idp(101) });
    expect(await demander('changer_carte_conjoint', { personne: '101' })).toMatchObject({ demandes: ['personne'], recherches: { personne: '101' } });
    // Un conjoint n'est pas un agent, même choisi par son IDP.
    expect((await demander('mettre_a_la_retraite', { agent: 'Exemple Claire' })).demandes).toEqual(['agent']);
    await expect(outil('mettre_a_la_retraite').preparer({ agent: idp(101, 'CJT01') } as never, { utilisateur: admin })).rejects.toThrow('n’est pas un agent');
    await creer({ matricule: '140', nom: 'Rabe', prenom: 'Jean', dateNaissance: '1970-01-01' });
    const homonymes = await demander('modifier_agent', { agent: 'Rabe Jean' });
    expect(homonymes).toMatchObject({ demandes: ['agent'], recherches: { agent: 'Rabe Jean' }, champs: expect.arrayContaining([expect.objectContaining({ nom: 'agent', parmi: 'AGENT' })]) });
  });
});

describe('Remplacer une carte', () => {
  it.each([
    ['changer_carte_professionnelle', { agent: idp(101) }, 'Rabe Jean (101)', { type: 'agent', id: 101 }],
    ['changer_carte_conjoint', { personne: idp(101, 'CJT01') }, 'Exemple Claire', { type: 'famille', id: expect.any(Number) }],
    ['changer_carte_enfant', { personne: idp(101, 'EFT01') }, 'Rabe Pauline', { type: 'famille', id: expect.any(Number) }],
  ])('%s : supprime l’ancienne image, et refuse une seconde carte devenue fausse', async (nom, qui, titre, carteActuelle) => {
    const [carte, autre] = [await proposer(nom, qui), await proposer(nom, qui)];
    expect(carte).toMatchObject({ titre: expect.stringContaining(titre), carteActuelle, fichier: { type: 'image' } });
    expect(JSON.stringify(carte)).not.toMatch(/\.png|etat/);
    const avant = disque.size;
    expect(await actions.confirmer(carte.id, admin, image)).toMatchObject({ statut: 'EXECUTEE' });
    expect(journal).toHaveBeenLastCalledWith(expect.stringMatching(/^Mise à jour de la carte .* \(assistant\)$/));
    expect(disque.has(`${fichiers}.png`)).toBe(true);
    expect(disque.size).toBe(avant);
    expect(await actions.confirmer(autre.id, admin, image)).toMatchObject({ statut: 'ECHOUEE', resultat: expect.stringContaining('Les données ont changé') });
    expect(disque.size).toBe(avant);
  });
});

describe('Consulter', () => {
  const lire = async (nom: string, bruts: object) => {
    const lecture = executeur.trouver(nom, admin) as OutilConsultation<never>;
    return lecture.executer(await executeur.valider(lecture, bruts, admin), { utilisateur: admin });
  };

  it('donne la fiche et la famille, sans le chemin des images', async () => {
    const lue = await lire('lire_agent', { agent: '101' });
    expect(lue).toMatchObject({
      matricule: 101, situation: 'EN_ACTIVITE', affectation: 'Ressources humaines (DRH)', service: 'Paie (PAIE)', categorie: null,
      famille: [{ lien: 'CONJOINT', prenom: 'Claire' }, { lien: 'CONJOINT', prenom: 'Anne' }, { lien: 'ENFANT', prenom: 'Pauline' }, { lien: 'ENFANT', prenom: 'Lina' }],
    });
    expect(JSON.stringify(lue)).not.toMatch(/path|png/i);
    const afficher = executeur.trouver('afficher_agent', admin) as OutilConsultation<never>;
    expect(afficher.document!({ agent: idp(101) } as never)).toEqual({ type: 'agent', agent: 101 });
  });

  it('liste par structure, service ou situation', async () => {
    const matricules = async (bruts: object) => ((await lire('lister_agents', bruts)) as { elements: { matricule: number }[] }).elements.map(({ matricule }) => matricule).sort();
    expect(await matricules({ structure: 'agence sud' })).toEqual([130]);
    expect(await matricules({ structure: 'AG1' })).toEqual([120]);
    expect(await matricules({ situation: 'RETRAITE' })).toEqual([111]);
    expect(await matricules({ service: 'paie' })).toEqual([101, 114, 121, 140]);
    expect(await matricules({ structure: 'Inconnue' })).toEqual([]);
  });
});

it('reconnaît une image à son contenu', () => {
  const type = (...octets: (number | string)[]) => lireType(Buffer.concat(octets.map((o) => (typeof o === 'string' ? Buffer.from(o, 'latin1') : Buffer.from([o])))), 'image');
  expect(type(0xff, 0xd8, 0xff, 0xe0)).toBe('image/jpeg');
  expect(type('RIFF', 1, 0, 0, 0, 'WEBPVP8 ')).toBe('image/webp');
  expect(type('RIFF', 1, 0, 0, 0, 'WAVEfmt ')).toBeUndefined();
  expect(type('<svg/>')).toBeUndefined();
  expect(type()).toBeUndefined();
});

it('refuse sans le droit, en le nommant', () => {
  const membre = ['ajouter', 'modifier', 'changer_carte'].flatMap((verbe) => ['conjoint', 'enfant'].map((qui) => [`${verbe}_${qui}`, `familles_agents.${verbe === 'ajouter' ? 'creer' : 'modifier'}`]));
  for (const [nom, code] of [['creer_agent', 'agents.creer'], ['modifier_agent', 'agents.modifier'], ['mettre_a_la_retraite', 'agents.modifier'], ['changer_carte_professionnelle', 'agents.modifier'], ['creer_agent', 'structures.lire'], ...membre]) {
    expect(() => outil(nom, avec(...CODES_PERMISSIONS.filter((c) => c !== code)))).toThrow(/demande un droit que vous n’avez pas/);
  }
});
