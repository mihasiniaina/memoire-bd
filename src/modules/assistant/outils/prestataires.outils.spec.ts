import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PrismaPGlite } from 'pglite-prisma-adapter';
import { PrismaClient } from '../../../generated/prisma/client.js';
import { createAuditExtension } from '../../../infrastructure/audit/audit.extension.js';
import type { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import type { UtilisateurAuthentifie } from '../../auth/auth.types.js';
import { LocationRepository } from '../../location/repositories/location.repository.js';
import { NotificationService } from '../../notification/notification.service.js';
import { PrestationRepository } from '../../prestation/repositories/prestation.repository.js';
import { ProviderCategoryRepository } from '../../provider-category/repositories/provider-category.repository.js';
import { ProviderRepository } from '../../provider/repositories/provider.repository.js';
import { UpdateProviderConventionUseCase } from '../../provider/use-cases/provider-convention.update.js';
import { SaveProviderUseCase } from '../../provider/use-cases/provider.save.js';
import { UpdateProviderUseCase } from '../../provider/use-cases/provider.update.js';
import { CODES_PERMISSIONS } from '../../securite/permissions/permission-codes.js';
import { garderValeurs, lireDemande, preparerAction } from '../domain/complement.js';
import { etatConvention } from '../domain/convention.js';
import type { OutilAction, OutilConsultation } from '../domain/outil.js';
import { ActionsService } from '../services/actions.service.js';
import { ComplementsService } from '../services/complements.service.js';
import { ExecuteurOutilsService } from '../services/executeur-outils.service.js';
import { OutilsConsultation } from './consultation.outils.js';
import { OutilsPrestataires } from './prestataires.outils.js';

/** Les trois actions, avec les vraies opérations de l'API, sur le schéma réel. Seul le disque est simulé. */
const DOSSIER = join(process.cwd(), 'prisma', 'migrations');
const avec = (...permissions: string[]): UtilisateurAuthentifie => ({
  id: 7, keycloakId: null, email: null, nom: 'U', actif: true, roles: [], groupes: [], permissions,
});
const admin = avec(...CODES_PERMISSIONS);
const sansAjout = avec(...CODES_PERMISSIONS.filter((code) => code !== 'prestations.creer'));
const pdf = { buffer: Buffer.from('%PDF-1.4 essai') };

let db: PGlite;
let prisma: PrismaClient;
let executeur: ExecuteurOutilsService;
let complements: ComplementsService;
let actions: ActionsService;
let modification: UpdateProviderUseCase;
let conversationId: string;
const journal = vi.fn();
/** Fichiers présents dans le stockage. */
const disque = new Set<string>(['ancien.pdf']);
let fichiers = 0;

beforeAll(async () => {
  db = new PGlite({ extensions: { btree_gist } });
  for (const migration of readdirSync(DOSSIER).filter((nom) => !nom.endsWith('.toml')).sort()) {
    await db.exec(readFileSync(join(DOSSIER, migration, 'migration.sql'), 'utf8'));
  }
  await db.exec(`
    SET TIME ZONE 'UTC';
    INSERT INTO utilisateur.utilisateur (id, nom) VALUES (7, 'U');
    INSERT INTO pec.lieux (id, nom) VALUES (1, 'Antsirabe'), (2, 'Toliara');
    INSERT INTO pec.categories_prestataire (id, nom) VALUES (1, 'Clinique');
    INSERT INTO pec.prestataires (id, nom, adresse, status_prestataire, nif, stat,
      dt_debut_convention, dt_fin_convention, convention_path, lieu_id, categorie_id)
    VALUES (101, 'Clinique du Lac', 'Rue 1', 'privee', 'N1', 'S1', '2026-01-01', '2026-12-31', 'ancien.pdf', 1, 1),
           (102, 'Hôpital', 'Rue 2', 'public', 'N2', 'S2', '2026-01-01', '2030-01-01', 'c', 2, 1);
    INSERT INTO pec.prestations (id, nom, cle)
    VALUES (101, 'Consultation', 'consultation'), (102, 'Radiologie', 'radiologie'), (103, 'Échographie', 'echographie');
    INSERT INTO pec.prestataire_prestations (prestataire_id, prestation_id) VALUES (101, 101), (101, 103), (102, 102);
  `);
  prisma = createAuditExtension(new PrismaClient({ adapter: new PrismaPGlite(db) }), () => 7);
  const p = prisma as unknown as PrismaService;
  const n = new NotificationService(p, { declencher: () => undefined } as never);
  const stockage = {
    savePdf: async () => { const chemin = `${++fichiers}.pdf`; disque.add(chemin); return chemin; },
    deletePdf: async (chemin: string) => void disque.delete(chemin),
  } as never;
  const [prestataires, lieux, categories, prestations] = [
    new ProviderRepository(p), new LocationRepository(p), new ProviderCategoryRepository(p), new PrestationRepository(p),
  ];
  const absent = null as never;
  modification = new UpdateProviderUseCase(prestataires, prestations, n);
  executeur = new ExecuteurOutilsService([
    ...new OutilsConsultation(absent, prestataires as never, lieux, absent, absent, absent, absent, absent).outils,
    ...new OutilsPrestataires(
      prestataires, lieux, categories, prestations, new SaveProviderUseCase(prestataires, prestations, n), modification,
      new UpdateProviderConventionUseCase(prestataires, stockage, n), stockage,
    ).outils,
  ]);
  complements = new ComplementsService(executeur);
  actions = new ActionsService(p, executeur, { setAction: journal } as never);
  conversationId = (await prisma.conversationAssistant.create({ data: { utilisateurId: 7, titre: 'x' } })).id;
}, 60_000);

afterAll(async () => {
  await prisma?.$disconnect();
  await db?.close();
});

const outil = (nom: string, qui = admin) => executeur.trouver(nom, qui) as OutilAction<never>;
const demander = (nom: string, valeurs: object, qui = admin) => complements.demander(outil(nom, qui), garderValeurs(valeurs, outil(nom)), [], qui);
const verifier = (nom: string, valeurs: object, qui = admin) => complements.verifier(outil(nom, qui), garderValeurs(valeurs, outil(nom)), qui);
const controler = (nom: string, valeurs: object) => complements.controler(outil(nom), garderValeurs(valeurs, outil(nom)), admin);
const refus = (nom: string, valeurs: object, qui = admin) => verifier(nom, valeurs, qui).then(() => null, (e: { champs?: object }) => e.champs);
const proposer = async (nom: string, valeurs: object) => actions.proposer(outil(nom), await verifier(nom, valeurs), conversationId, admin);
const lignes = ({ lignes: l }: { lignes: { champ: string; avant?: string | null; apres: string | null }[] }) =>
  Object.fromEntries(l.map(({ champ, avant, apres }) => [champ, avant === undefined ? apres : [avant, apres]]));
const couvertes = async (id: number) =>
  (await prisma.prestatairePrestation.findMany({ where: { prestataireID: id }, select: { prestation: { select: { nom: true } } } })).map((l) => l.prestation.nom).sort();

let numero = 0;
const fiche = (plus: object = {}) => ({
  nom: 'Clinique Modèle', statut: 'PRIVE', categorieID: 'clinique', lieuID: 'Antsirabe', nif: `NIF-${++numero}`, stat: `STAT-${numero}`, adresse: 'Lot 12',
  dateDebutConvention: '2027-01-01', dateFinConvention: '31/12/2027', prestations: ['Radiologie'], ...plus,
});
const nouveau = async (plus: object = {}) => {
  const { nom } = { nom: `P${numero + 1}`, ...plus };
  const carte = await proposer('creer_prestataire', fiche({ nom, ...plus }));
  expect(await actions.confirmer(carte.id, admin, pdf)).toMatchObject({ statut: 'EXECUTEE' });
  return (await prisma.prestataire.findFirstOrThrow({ where: { nom } })).id;
};

describe('Créer', () => {
  it('demande par groupes ce qui manque, sans redemander ce qui est dit', async () => {
    const complement = await demander('creer_prestataire', { nom: 'Clinique Modèle', statut: 'privé', lieuID: 'antsirabe', nif: 'N1' });
    expect(complement.demandes).toEqual([
      'categorieID', 'nif', 'stat', 'adresse', 'dateDebutConvention', 'dateFinConvention', 'echeanceRenouvellement', 'echeanceResiliation', 'prestations', 'observation',
    ]);
    expect(complement.valeurs).toMatchObject({ statut: 'PRIVE', lieuID: '1', nif: 'N1' });
    expect(complement.erreurs).toEqual({ nif: 'Ce NIF est déjà celui de Clinique du Lac.' });
    expect([...new Set(complement.champs.map(({ groupe }) => groupe))]).toEqual(['Identité', 'Coordonnées', 'Convention', 'Prestations']);
    expect(complement.champs.find(({ nom }) => nom === 'prestations')).toMatchObject({ type: 'liste', ajout: true, obligatoire: true });
  });

  it('contrôle un groupe sans parler des suivants', async () => {
    expect(await controler('creer_prestataire', { nif: 'N1', stat: 'S2' })).toEqual({
      nif: 'Ce NIF est déjà celui de Clinique du Lac.', stat: 'Ce STAT est déjà celui de Hôpital.',
    });
    expect(await controler('creer_prestataire', { dateDebutConvention: '2027-01-01', dateFinConvention: '2027-01-01' })).toEqual({
      dateFinConvention: 'Choisissez une date après le début, le 01/01/2027.',
    });
    expect(await controler('creer_prestataire', { nif: 'libre', stat: 'libre' })).toEqual({});
  });

  it('refuse une liste vide, un lieu inconnu et une date inexistante', async () => {
    expect(await refus('creer_prestataire', fiche({ prestations: [] }))).toEqual({ prestations: 'Choisissez au moins une valeur.' });
    expect(await refus('creer_prestataire', fiche({ lieuID: 'Ailleurs', dateFinConvention: '2027-02-31' }))).toEqual({
      lieuID: '« Ailleurs » n’est pas dans la liste.', dateFinConvention: 'Cette date n’existe pas : choisissez-en une autre.',
    });
  });

  it('crée avec le PDF, la nouvelle prestation et les traces habituelles', async () => {
    const carte = await proposer('creer_prestataire', fiche({ prestations: ['radiologie', 'Kinésithérapie'], echeanceRenouvellement: 'Deux mois avant' }));
    expect(carte).toMatchObject({ titre: 'Créer le prestataire Clinique Modèle', fichier: { libelle: 'Convention signée (PDF)', tailleMax: 10 * 1024 * 1024 } });
    expect(lignes(carte)).toEqual({
      Statut: 'Privé', Catégorie: 'Clinique', Lieu: 'Antsirabe', Adresse: 'Lot 12', NIF: `NIF-${numero}`, STAT: `STAT-${numero}`,
      Convention: 'Du 01/01/2027 au 31/12/2027', 'Échéance de renouvellement': 'Deux mois avant', Prestations: 'Kinésithérapie, Radiologie',
      'À savoir': '« Kinésithérapie » sera ajoutée à la liste commune des prestations.',
    });
    expect(await prisma.prestation.count()).toBe(3);

    const avant = new Set(disque);
    expect(await actions.confirmer(carte.id, admin, pdf)).toMatchObject({ statut: 'EXECUTEE', resultat: 'C’est fait : le prestataire Clinique Modèle est créé, avec sa convention.' });
    expect(journal).toHaveBeenLastCalledWith('Création d’un prestataire (assistant)');
    const cree = await prisma.prestataire.findFirstOrThrow({ where: { nom: 'Clinique Modèle' } });
    expect(cree).toMatchObject({ lieuID: 1, categorieID: 1, echeanceRenouvellement: 'Deux mois avant', echeanceResiliation: null, conventionPath: [...disque].find((f) => !avant.has(f)) });
    expect(await couvertes(cree.id)).toEqual(['Kinésithérapie', 'Radiologie']);
  });

  it('garde la carte utilisable tant que le PDF manque ou est faux', async () => {
    const carte = await proposer('creer_prestataire', fiche({ nom: 'Avec PDF' }));
    await expect(actions.confirmer(carte.id, admin)).rejects.toThrow('Choisissez le PDF pour confirmer.');
    await expect(actions.confirmer(carte.id, admin, { buffer: Buffer.from('PK docx') })).rejects.toThrow('n’est pas un PDF');
    expect(await actions.confirmer(carte.id, admin, pdf)).toMatchObject({ statut: 'EXECUTEE' });
  });

  it('ne garde aucun fichier si le NIF est pris entre-temps, avant ou pendant l’écriture', async () => {
    const carte = await proposer('creer_prestataire', fiche({ nif: 'PRIS', nom: 'Second' }));
    await nouveau({ nif: 'PRIS', nom: 'Premier' });
    const avant = [...disque];
    expect(await actions.confirmer(carte.id, admin, pdf)).toMatchObject({ statut: 'ECHOUEE', resultat: 'Ce NIF est déjà celui de Premier.' });
    // Refus de la base elle-même : le fichier déjà écrit est retiré.
    const creer = outil('creer_prestataire');
    const arguments_ = await executeur.valider(creer, { ...fiche({ nif: 'PRIS' }), dateFinConvention: '2027-12-31', categorieID: 1, lieuID: 1 }, admin);
    await expect(creer.executer(arguments_, { utilisateur: admin, fichier: pdf })).rejects.toThrow();
    expect([...disque]).toEqual(avant);
  });

  it('n’ajoute une prestation que choisie à l’écran, et avec le droit', async () => {
    const devinee = await demander('creer_prestataire', fiche({ prestations: ['Radiologi', 'Consultation'] }));
    expect(devinee).toMatchObject({
      demandes: expect.arrayContaining(['prestations']), recherches: { prestations: 'Radiologi' }, valeurs: { prestations: ['Consultation'] },
      erreurs: { prestations: '« Radiologi » : pas dans la liste.' },
    });
    expect(await refus('creer_prestataire', fiche({ prestations: ['Scanner'] }), sansAjout)).toEqual({ prestations: '« Scanner » : pas dans la liste.' });
    const { champs } = await demander('creer_prestataire', {}, sansAjout);
    expect(champs.find(({ nom }) => nom === 'prestations')).not.toHaveProperty('ajout');
    // Droit retiré entre la carte et le clic.
    const carte = await proposer('creer_prestataire', fiche({ prestations: ['Scanner'] }));
    expect(await actions.confirmer(carte.id, sansAjout, pdf)).toMatchObject({ statut: 'ECHOUEE', resultat: expect.stringContaining('demande le droit') });
    expect(await prisma.prestation.count({ where: { cle: 'scanner' } })).toBe(0);
  });
});

describe('Modifier', () => {
  it('ajoute et retire sans toucher au reste', async () => {
    const id = await nouveau({ prestations: ['Consultation', 'Échographie'] });
    const { nom } = await prisma.prestataire.findUniqueOrThrow({ where: { id } });
    const compris = await demander('modifier_prestataire', { prestataireID: nom, prestationsAjoutees: 'radiologie', dateFinConvention: '2028-12-31' });
    expect(compris).toMatchObject({ demandes: [], valeurs: { prestataireID: id, prestations: ['Consultation', 'Échographie', 'Radiologie'] } });
    const carte = await actions.proposer(outil('modifier_prestataire'), compris, conversationId, admin);
    expect(lignes(carte)).toEqual({
      'Fin de convention': ['31/12/2027', '31/12/2028'], 'Prestations ajoutées': 'Radiologie', 'Prestations gardées': 'Consultation, Échographie',
      'À savoir': expect.stringContaining('Les attestations déjà créées ne changent pas.'),
    });
    expect(carte.fichier).toBeUndefined();
    expect(await actions.confirmer(carte.id, admin)).toMatchObject({ statut: 'EXECUTEE' });
    expect(journal).toHaveBeenLastCalledWith('Modification d’un prestataire (assistant)');
    expect(await couvertes(id)).toEqual(['Consultation', 'Radiologie', 'Échographie']);

    const retrait = await demander('modifier_prestataire', { prestataireID: id, prestationsRetirees: ['Consultation'], prestationsAjoutees: ['Radiologie'] });
    expect(retrait.valeurs.prestations).toEqual(['Échographie', 'Radiologie']);
  });

  it('dit ce qui n’est pas reconnu, avec les prestations actuelles cochées', async () => {
    expect(await demander('modifier_prestataire', { prestataireID: 101, prestationsAjoutees: ['Radio X'], prestationsRetirees: ['Chirurgie'] })).toMatchObject({
      demandes: ['prestations'], valeurs: { prestations: ['Consultation', 'Échographie'] }, libelles: { prestations: 'Consultation, Échographie' },
      erreurs: { prestations: '« Radio X » : pas dans la liste. « Chirurgie » : pas parmi les valeurs actuelles.' },
    });
  });

  it('garde ce qui est à ajouter jusqu’au choix du prestataire', async () => {
    const attente = await demander('modifier_prestataire', { prestataireID: 'clinique', prestationsAjoutees: ['Radiologie'] });
    expect(attente).toMatchObject({ demandes: ['prestataireID'], recherches: { prestataireID: 'clinique' }, valeurs: { prestationsAjoutees: ['Radiologie'] } });
    expect(await verifier('modifier_prestataire', { ...attente.valeurs, prestataireID: 101 })).toMatchObject({
      demandes: [], valeurs: { prestations: ['Consultation', 'Échographie', 'Radiologie'] },
    });
    // Un nom inconnu se corrige sur la carte suivante, qui montre les prestations actuelles.
    expect(await verifier('modifier_prestataire', { prestataireID: 101, prestationsAjoutees: ['Radio X'] })).toMatchObject({
      demandes: ['prestations'], erreurs: { prestations: '« Radio X » : pas dans la liste.' }, actuels: { prestations: 'Consultation, Échographie' },
    });
  });

  it('demande ce qui change, et refuse ce qui ne change rien', async () => {
    const complement = await demander('modifier_prestataire', { prestataireID: 'Clinique du Lac' });
    expect(complement.actuels).toMatchObject({ nom: 'Clinique du Lac', lieuID: 'Antsirabe', observation: '', prestations: 'Consultation, Échographie' });
    expect(complement.demandes).toHaveLength(13);
    expect(complement.champs.find(({ nom }) => nom === 'prestations')?.coches).toEqual(['Consultation', 'Échographie']);
    expect(await refus('modifier_prestataire', { prestataireID: 101, nif: 'N1', prestations: ['Consultation', 'Échographie'] })).toEqual({
      nif: 'C’est déjà la valeur actuelle.', prestations: 'C’est déjà la valeur actuelle.',
    });
    expect(await refus('modifier_prestataire', { prestataireID: 101, nif: 'N2', dateDebutConvention: '2027-05-01' })).toEqual({
      nif: 'Ce NIF est déjà celui de Hôpital.', dateDebutConvention: 'Choisissez une date avant la fin, le 31/12/2026.',
    });
  });

  it('efface une information facultative', async () => {
    const id = await nouveau({ observation: 'Ancienne' });
    const carte = await proposer('modifier_prestataire', { prestataireID: id, observation: '' });
    expect(lignes(carte)).toMatchObject({ Observation: ['Ancienne', 'Aucune'] });
    await actions.confirmer(carte.id, admin);
    expect((await prisma.prestataire.findUniqueOrThrow({ where: { id } })).observation).toBeNull();
  });

  it('ne fait rien si la fiche a changé depuis la carte', async () => {
    const id = await nouveau();
    const carte = await proposer('modifier_prestataire', { prestataireID: id, adresse: 'Rue neuve' });
    await modification.updatePartial(id, { observation: 'Autre personne' });
    expect(await actions.confirmer(carte.id, admin)).toMatchObject({ statut: 'ECHOUEE', resultat: expect.stringContaining('Les données ont changé') });
    expect((await prisma.prestataire.findUniqueOrThrow({ where: { id } })).adresse).toBe('Lot 12');
  });
});

describe('Remplacer la convention', () => {
  it('remplace le PDF, supprime l’ancien et refuse une seconde carte devenue fausse', async () => {
    const [carte, autre] = [await proposer('remplacer_convention', { prestataireID: 101 }), await proposer('remplacer_convention', { prestataireID: 101 })];
    expect(lignes(carte)).toMatchObject({ 'Convention actuelle': 'Du 01/01/2026 au 31/12/2026', 'À savoir': expect.stringContaining('L’ancien PDF sera supprimé.') });
    expect(await actions.confirmer(carte.id, admin, pdf)).toMatchObject({ statut: 'EXECUTEE' });
    expect(journal).toHaveBeenLastCalledWith('Mise à jour de la convention d’un prestataire (assistant)');
    const { conventionPath } = await prisma.prestataire.findUniqueOrThrow({ where: { id: 101 } });
    expect([disque.has('ancien.pdf'), disque.has(conventionPath)]).toEqual([false, true]);
    const avant = [...disque];
    expect(await actions.confirmer(autre.id, admin, pdf)).toMatchObject({ statut: 'ECHOUEE' });
    expect([...disque]).toEqual(avant);
  });
});

describe('Consulter', () => {
  const lire = async (nom: string, bruts: object) => {
    const lecture = executeur.trouver(nom, admin) as OutilConsultation<never>;
    return lecture.executer(await executeur.valider(lecture, bruts, admin), { utilisateur: admin });
  };

  it('donne la fiche et son document, sans le chemin du PDF', async () => {
    const lue = await lire('lire_prestataire', { prestataireID: 102 });
    expect(lue).toMatchObject({ nom: 'Hôpital', statut: 'PUBLIC', categorie: 'Clinique', ville: 'Toliara', finConvention: '2030-01-01', convention: 'En cours', prestations: ['Radiologie'] });
    expect(JSON.stringify(lue)).not.toMatch(/path/i);
    const afficher = executeur.trouver('afficher_prestataire', admin) as OutilConsultation<never>;
    expect(afficher.document!({ prestataireID: 102 } as never)).toEqual({ type: 'prestataire', prestataire: 102 });
  });

  it('classe une convention comme la page Prestataires', () => {
    const etat = (fin: string) => etatConvention(new Date(fin), '2026-12-21');
    expect(['2026-12-20', '2026-12-21', '2027-02-18', '2027-02-19', '2027-03-01'].map(etat)).toEqual(['EXPIREE', 'A_RENOUVELER', 'A_RENOUVELER', 'EN_COURS', 'EN_COURS']);
  });

  it('cherche par état de convention', async () => {
    const { elements } = (await lire('rechercher_prestataires', { nom: 'Hôpital', convention: 'EN_COURS' })) as { elements: object[] };
    expect(elements).toEqual([expect.objectContaining({ id: 102, convention: 'EN_COURS' })]);
    expect(await lire('rechercher_prestataires', { nom: 'Hôpital', convention: 'EXPIREE' })).toMatchObject({ total: 0 });
  });
});

it('dit au modèle de donner les écarts, et lit un paramètre répété comme une liste', () => {
  const { description } = preparerAction([outil('modifier_prestataire'), outil('creer_prestataire')])!;
  expect(description).toContain('prestationsAjoutees? = Prestations à ajouter');
  expect(description).toContain('prestations = Prestations, plusieurs possibles');
  const { valeurs } = lireDemande({ action: 'x', valeurs: ['A', 'B', 'C'].map((valeur) => ({ parametre: 'prestations', valeur })) });
  expect(garderValeurs({ ...valeurs, nom: ['Un', 'Deux'] }, outil('creer_prestataire'))).toEqual({ prestations: ['A', 'B', 'C'], nom: 'Deux' });
});

it('refuse sans le droit, en le nommant', () => {
  for (const [nom, code] of [['creer_prestataire', 'prestataires.creer'], ['modifier_prestataire', 'prestataires.modifier'], ['remplacer_convention', 'prestataires.modifier'], ['creer_prestataire', 'categories.lire']]) {
    expect(() => outil(nom, avec(...CODES_PERMISSIONS.filter((c) => c !== code)))).toThrow(/demande un droit que vous n’avez pas/);
  }
});
