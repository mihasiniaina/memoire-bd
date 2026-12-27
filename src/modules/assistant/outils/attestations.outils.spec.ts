import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PrismaPGlite } from 'pglite-prisma-adapter';
import { PrismaClient } from '../../../generated/prisma/client.js';
import { createAuditExtension } from '../../../infrastructure/audit/audit.extension.js';
import type { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { AgentRepository } from '../../agent/repositories/agent.repository.js';
import { AttestationRepository } from '../../attestation/repositories/attestation.repository.js';
import { MotifRefusRepository } from '../../attestation/repositories/motif-refus.repository.js';
import type { AttestationPdfService } from '../../attestation/services/attesatation-pdf.service.js';
import { ReadAttestationUseCase } from '../../attestation/use-cases/attestation.read.js';
import { ReviewAttestationUseCase } from '../../attestation/use-cases/attestation.review.js';
import { SaveAttestationUseCase } from '../../attestation/use-cases/attestation.save.js';
import { UpdateAttestationUseCase } from '../../attestation/use-cases/attestation.update.js';
import { UseAttestationUseCase } from '../../attestation/use-cases/attestation.use.js';
import type { UtilisateurAuthentifie } from '../../auth/auth.types.js';
import { BeneficiaryRepository } from '../../beneficiary/repositories/beneficiary.repository.js';
import { UpdateBeneficiaryUseCase } from '../../beneficiary/use-cases/beneficiary.update.js';
import { LocationRepository } from '../../location/repositories/location.repository.js';
import { NotificationService } from '../../notification/notification.service.js';
import { StructureOrganisationnelleRepository } from '../../organizational-structure/repositories/structure-orga.repository.js';
import { ProviderRepository } from '../../provider/repositories/provider.repository.js';
import { CODES_PERMISSIONS } from '../../securite/permissions/permission-codes.js';
import { garderValeurs, preparerAction, type Valeurs } from '../domain/complement.js';
import { lireNumero } from '../domain/etat-affiche.js';
import type { OutilAction, OutilConsultation } from '../domain/outil.js';
import { ActionsService } from '../services/actions.service.js';
import { ComplementsService } from '../services/complements.service.js';
import { ExecuteurOutilsService } from '../services/executeur-outils.service.js';
import { OutilsAttestations } from './attestations.outils.js';
import { OutilsConsultation } from './consultation.outils.js';

/** Les six actions, avec les vraies opérations de l'API, sur le schéma réel. Seul le PDF est simulé. */
const DOSSIER = join(process.cwd(), 'prisma', 'migrations');
const avec = (...permissions: string[]): UtilisateurAuthentifie => ({
  id: 7, keycloakId: null, email: null, nom: 'U', actif: true, roles: [], groupes: [], permissions,
});
const admin = avec(...CODES_PERMISSIONS);
/** Jour à `decalage` jours d'aujourd'hui, AAAA-MM-JJ. */
const dans = (decalage: number) => {
  const d = new Date();
  d.setDate(d.getDate() + decalage);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
};
const enClair = (iso: string) => iso.split('-').reverse().join('/');

let db: PGlite;
let prisma: PrismaClient;
let executeur: ExecuteurOutilsService;
let complements: ComplementsService;
let actions: ActionsService;
let conversationId: string;
const journal = vi.fn();
const pdfSupprimes: string[] = [];
let pdfs = 0;

beforeAll(async () => {
  db = new PGlite({ extensions: { btree_gist } });
  for (const migration of readdirSync(DOSSIER).filter((nom) => !nom.endsWith('.toml')).sort()) {
    await db.exec(readFileSync(join(DOSSIER, migration, 'migration.sql'), 'utf8'));
  }
  await db.exec(`
    SET TIME ZONE 'UTC';
    INSERT INTO utilisateur.utilisateur (id, nom) VALUES (7, 'U');
    INSERT INTO pec.lieux (id, nom) VALUES (1, 'Antsirabe');
    INSERT INTO pec.categories_prestataire (id, nom) VALUES (1, 'Clinique');
    INSERT INTO pec.prestataires (id, nom, adresse, status_prestataire, nif, stat,
      dt_debut_convention, dt_fin_convention, convention_path, lieu_id, categorie_id)
    VALUES (1, 'Clinique du Lac', 'a', 'privee', 'N1', 'S1', '2026-01-01', '2030-01-01', 'c', 1, 1),
           (2, 'Hôpital', 'a', 'privee', 'N2', 'S2', '2026-01-01', '2030-01-01', 'c', 1, 1);
    INSERT INTO pec.prestations (id, nom, cle)
    VALUES (1, 'Consultation', 'consultation'), (2, 'Radiologie', 'radiologie'), (3, 'Chirurgie', 'chirurgie');
    INSERT INTO pec.prestataire_prestations (prestataire_id, prestation_id) VALUES (1, 1), (1, 2), (2, 2), (2, 3);
  `);
  prisma = createAuditExtension(new PrismaClient({ adapter: new PrismaPGlite(db) }), () => 7);
  const agent = async (nom: string, prenom: string, matricule: number) => {
    const { id } = await prisma.personne.create({ data: { nom, prenom, dateNaissance: new Date('1960-01-01'), sexe: 'MASCULIN' } });
    await prisma.agent.create({
      data: { id, matricule, agentType: 'AGENT_RETRAITE', carteProfessionnellePath: 'c.png', dateEntree: new Date('2000-01-01'), statutPEC: 'AGENT' },
    });
    await prisma.beneficiaire.create({ data: { id, idp: `${matricule}-A` } });
  };
  await agent('RABE', 'Hery', 1);
  await agent('RASOA', 'Lala', 2);

  const p = prisma as unknown as PrismaService;
  const n = new NotificationService(p, { declencher: () => undefined } as never);
  const pdf = {
    generateAndSave: async () => `${++pdfs}.pdf`,
    delete: async (chemin: string) => void pdfSupprimes.push(chemin),
  } as unknown as AttestationPdfService;
  const [attestations, motifs, beneficiaires, prestataires, agents, structures, lieux] = [
    new AttestationRepository(p), new MotifRefusRepository(p), new BeneficiaryRepository(p), new ProviderRepository(p),
    new AgentRepository(p), new StructureOrganisationnelleRepository(p), new LocationRepository(p),
  ];
  const absent = null as never;
  const lectures = new OutilsConsultation(beneficiaires, prestataires as never, lieux, attestations, absent, absent, absent, absent);
  const outils = new OutilsAttestations(
    attestations, new ReadAttestationUseCase(attestations, motifs),
    new SaveAttestationUseCase(p, beneficiaires, prestataires, agents, structures, lieux, pdf, attestations, n),
    new UpdateAttestationUseCase(p, attestations, pdf, beneficiaires, prestataires, agents, structures, lieux, n),
    new ReviewAttestationUseCase(p, attestations, motifs, pdf, n), new UseAttestationUseCase(p, attestations),
    beneficiaires, new UpdateBeneficiaryUseCase(beneficiaires, n), prestataires, lieux,
  );
  executeur = new ExecuteurOutilsService([...lectures.outils, ...outils.outils]);
  complements = new ComplementsService(executeur);
  actions = new ActionsService(p, executeur, { setAction: journal } as never);
  conversationId = (await prisma.conversationAssistant.create({ data: { utilisateurId: 7, titre: 'x' } })).id;
}, 60_000);

afterAll(async () => {
  await prisma?.$disconnect();
  await db?.close();
});

const outil = (nom: string, qui = admin) => executeur.trouver(nom, qui) as OutilAction<never>;
const demander = (nom: string, valeurs: object) => complements.demander(outil(nom), garderValeurs(valeurs, outil(nom)), [], admin);
const verifier = (nom: string, valeurs: object) => complements.verifier(outil(nom), garderValeurs(valeurs, outil(nom)), admin);
const refus = (nom: string, valeurs: object) => verifier(nom, valeurs).then(() => null, (e: { champs?: object }) => e.champs);
const proposer = async (nom: string, valeurs: object) => actions.proposer(outil(nom), await verifier(nom, valeurs), conversationId, admin);
const faire = async (nom: string, valeurs: Valeurs) => actions.confirmer((await proposer(nom, valeurs)).id, admin);
const lire = async (attestation: number) => {
  const lecture = executeur.trouver('lire_attestation', admin) as OutilConsultation<never>;
  return (await lecture.executer(await executeur.valider(lecture, { attestation }, admin), { utilisateur: admin })) as Record<string, unknown>;
};
const lignes = ({ lignes: l }: { lignes: { champ: string; avant?: string | null; apres: string | null }[] }) =>
  Object.fromEntries(l.map(({ champ, avant, apres }) => [champ, avant === undefined ? apres : [avant, apres]]));

let jours = 0;
/** Nouvelle attestation, un jour différent à chaque fois. Renvoie son numéro. */
const nouvelle = async (plus: object = {}) => {
  const { resultat, statut } = await faire('demander_attestation', {
    idpBeneficiaire: '1-A', prestataireID: 1, prestationID: '2', datePEC: dans(-(++jours)), ...plus,
  });
  expect(statut).toBe('EXECUTEE');
  return Number(/- 0*(\d+) est demandée/.exec(resultat!)![1]);
};

it('lit un numéro comme on l’écrit', () => {
  expect(['412', '2026 - 412', '2026-412', 'n° 036', '2026 - 036'].map(lireNumero)).toEqual([
    { id: 412 }, { id: 412, annee: 2026 }, { id: 412, annee: 2026 }, { id: 36 }, { id: 36, annee: 2026 },
  ]);
  expect(['Rabe', '', '0', '412 bis'].map(lireNumero)).toEqual([null, null, null, null]);
});

describe('Demander', () => {
  it('montre ce qui est compris, et propose les prestations du prestataire', async () => {
    const complement = await demander('demander_attestation', { idpBeneficiaire: 'Rabe Hery', prestataireID: 'Clinique du Lac', prestationID: 'radiologie' });
    expect(complement).toMatchObject({
      demandes: ['datePEC', 'servicePrestataire'], valeurs: { idpBeneficiaire: '1-A', prestataireID: 1, prestationID: '2' },
    });
    expect(complement.erreurs).toBeUndefined();
    expect(complement.champs[2]).toMatchObject({ depend: 'prestataireID', options: [{ valeur: '1', libelle: 'Consultation' }, { valeur: '2', libelle: 'Radiologie' }] });
    expect(complement.champs[3]).toMatchObject({ type: 'date', min: dans(-365), max: dans(30) });
    // Sans prestataire, la prestation dite est gardée pour être reprise ensuite.
    const sans = await demander('demander_attestation', { prestationID: 'radiologie' });
    expect([sans.recherches, sans.erreurs]).toEqual([{ prestationID: 'radiologie' }, undefined]);
  });

  it('crée après la confirmation, avec le nom du journal', async () => {
    const carte = await proposer('demander_attestation', { idpBeneficiaire: '1-A', prestataireID: 1, prestationID: '1', datePEC: dans(0), servicePrestataire: 'ESSAI' });
    expect(lignes(carte)).toEqual({
      Personne: 'RABE Hery, agent, matricule 1', Prestataire: 'Clinique du Lac, Antsirabe', Prestation: 'Consultation', Date: enClair(dans(0)), Service: 'ESSAI',
    });
    expect(await prisma.attestation.count()).toBe(0);
    expect(await actions.confirmer(carte.id, admin)).toMatchObject({ statut: 'EXECUTEE' });
    expect(journal).toHaveBeenLastCalledWith('Création d’une attestation de prise en charge (assistant)');
    expect(await prisma.attestation.findMany({ select: { naturePrestation: true, servicePrestataire: true, statut: true } }))
      .toEqual([{ naturePrestation: 'Consultation', servicePrestataire: 'ESSAI', statut: 'EN_ATTENTE' }]);
  });

  it('refuse comme la page, sous le champ à corriger', async () => {
    const base = { idpBeneficiaire: '1-A', prestataireID: 1, prestationID: '1', datePEC: dans(0) };
    expect(await refus('demander_attestation', base)).toEqual({ datePEC: expect.stringContaining('identique existe déjà') });
    expect(await refus('demander_attestation', { ...base, prestationID: '3' })).toEqual({ prestationID: '« 3 » n’est pas dans la liste.' });
    for (const jour of [dans(31), dans(-366)]) {
      expect(await refus('demander_attestation', { ...base, datePEC: jour })).toEqual({ datePEC: expect.stringMatching(/^Choisissez une date entre le .* et le /) });
    }
    expect(await refus('demander_attestation', { ...base, datePEC: '2026-02-31' })).toEqual({ datePEC: expect.stringContaining('n’existe pas') });
    expect(await refus('demander_attestation', { ...base, servicePrestataire: 'x'.repeat(51) })).toEqual({ servicePrestataire: '50 caractères au plus.' });
    for (const jour of [dans(30), dans(-365), enClair(dans(1))]) expect(await refus('demander_attestation', { ...base, datePEC: jour })).toBeNull();
  });
});

describe('Choisir une attestation', () => {
  it('par numéro ou par nom, et seulement si l’action l’accepte', async () => {
    const id = await nouvelle({ idpBeneficiaire: '2-A' });
    const annee = new Date().getUTCFullYear();
    const attendu = { valeurs: { attestation: id }, libelles: { attestation: `${annee} - ${String(id).padStart(3, '0')}, RASOA Lala, Radiologie` } };
    for (const saisie of [id, String(id), `${annee} - ${id}`, 'lala rasoa']) expect(await verifier('valider_attestation', { attestation: saisie })).toMatchObject(attendu);
    expect(await refus('valider_attestation', { attestation: `1999 - ${id}` })).toEqual({ attestation: expect.stringContaining('introuvable') });
    // Un numéro faux est une erreur à montrer ; un nom est à chercher.
    expect(await demander('valider_attestation', { attestation: '9999' })).toMatchObject({ demandes: ['attestation'], recherches: {}, erreurs: { attestation: expect.any(String) } });
    const nom = await demander('valider_attestation', { attestation: 'Rabe' });
    expect([nom.recherches, nom.erreurs]).toEqual([{ attestation: 'Rabe' }, undefined]);
    expect(await refus('simuler_utilisation', { attestation: id, dateUtilisation: dans(0) })).toEqual({ attestation: expect.stringContaining('est en attente. Choisissez-en une validée ou expirée.') });
  });
});

describe('Modifier', () => {
  it('montre les valeurs d’aujourd’hui tant que rien ne change', async () => {
    const id = await nouvelle();
    const seule = await verifier('modifier_attestation', { attestation: id });
    expect(seule.demandes).toEqual(['idpBeneficiaire', 'prestataireID', 'prestationID', 'datePEC', 'servicePrestataire']);
    expect(seule.actuels).toEqual({
      idpBeneficiaire: 'RABE Hery, matricule 1', prestataireID: 'Clinique du Lac, Antsirabe', prestationID: 'Radiologie', datePEC: enClair(dans(-jours)), servicePrestataire: '',
    });
    expect(seule.champs[3].options).toHaveLength(2); // celles du prestataire actuel
  });

  it('change seulement ce qui est donné, et refait le PDF', async () => {
    const id = await nouvelle();
    const carte = await proposer('modifier_attestation', { attestation: id, prestataireID: 2, prestationID: 'chirurgie', servicePrestataire: 'ESSAI B' });
    expect(lignes(carte)).toEqual({
      Prestataire: ['Clinique du Lac, Antsirabe', 'Hôpital, Antsirabe'], Prestation: ['Radiologie', 'Chirurgie'], Service: ['Aucun', 'ESSAI B'],
      'À savoir': 'Le PDF de l’attestation sera refait.',
    });
    expect(await actions.confirmer(carte.id, admin)).toMatchObject({ statut: 'EXECUTEE' });
    expect(await lire(id)).toMatchObject({ prestataire: 'Hôpital', prestation: 'Chirurgie', service: 'ESSAI B', datePEC: dans(-jours), beneficiaire: 'RABE Hery' });
  });

  it('refuse une valeur identique, une prestation non couverte et un doublon', async () => {
    const id = await nouvelle({ prestationID: '1' });
    const autre = await nouvelle({ prestationID: '1' });
    expect(await refus('modifier_attestation', { attestation: id, prestataireID: 1 })).toEqual({ prestataireID: 'C’est déjà la valeur actuelle.' });
    expect(await refus('modifier_attestation', { attestation: id, prestataireID: 2 })).toEqual({ prestationID: expect.stringContaining('ne couvre pas') });
    expect(await refus('modifier_attestation', { attestation: autre, datePEC: dans(-(jours - 1)) })).toEqual({ datePEC: expect.stringContaining('identique existe déjà') });
  });
});

describe('Décider', () => {
  it('valide une fois, avec le dernier jour de validité', async () => {
    const id = await nouvelle();
    await prisma.beneficiaire.update({ where: { idp: '1-A' }, data: { observationIDP: 'dossier à compléter' } });
    const carte = await proposer('valider_attestation', { attestation: id });
    expect(lignes(carte)).toMatchObject({
      Observations: 'Matricule : aucune. Bénéficiaire : dossier à compléter', Validité: expect.stringMatching(/^Jusqu’au \d\d\/\d\d\/\d{4}$/), 'À savoir': 'Décision définitive.',
    });
    expect(await lire(id)).toMatchObject({ etat: 'EN_ATTENTE' });
    const jourAffiche = lignes(carte).Validité as string;
    expect(await actions.confirmer(carte.id, admin)).toMatchObject({ statut: 'EXECUTEE', resultat: expect.stringContaining(jourAffiche.slice(9)) });
    expect(await lire(id)).toMatchObject({ etat: 'VALIDEE' });
    for (const nom of ['valider_attestation', 'modifier_attestation']) {
      expect(await refus(nom, { attestation: id })).toEqual({ attestation: expect.stringContaining('est validée. Choisissez-en une en attente.') });
    }
  });

  it('refuse en reprenant un motif déjà utilisé, et supprime le PDF', async () => {
    const [un, deux] = [await nouvelle(), await nouvelle()];
    expect(await faire('refuser_attestation', { attestation: un, motif: 'Pièce manquante' })).toMatchObject({ statut: 'EXECUTEE' });
    const complement = await demander('refuser_attestation', { attestation: deux });
    expect(complement).toMatchObject({ demandes: ['motif', 'explication'] });
    expect(complement.champs[1]).toMatchObject({ longueur: 100, suggestions: ['Pièce manquante'] });
    const carte = await proposer('refuser_attestation', { attestation: deux, motif: 'PIECE  manquante', explication: 'Il manque l’ordonnance.' });
    expect(lignes(carte)).toMatchObject({ Motif: 'Pièce manquante', Explication: 'Il manque l’ordonnance.' });
    const avant = pdfSupprimes.length;
    expect(await actions.confirmer(carte.id, admin)).toMatchObject({ statut: 'EXECUTEE' });
    expect(pdfSupprimes.length).toBe(avant + 1);
    expect(await lire(deux)).toMatchObject({ etat: 'REFUSEE', motifRefus: 'Pièce manquante', explicationRefus: 'Il manque l’ordonnance.' });
    expect(await prisma.motifRefus.count()).toBe(1);
    expect(await refus('refuser_attestation', { attestation: await nouvelle(), motif: '???' })).toEqual({ motif: expect.stringContaining('au moins une lettre') });
  });

  it('ne fait rien si quelqu’un a décidé ou modifié entre la carte et le clic', async () => {
    const [decidee, modifiee] = [await nouvelle(), await nouvelle()];
    const cartes = [await proposer('refuser_attestation', { attestation: decidee, motif: 'Autre' }), await proposer('valider_attestation', { attestation: modifiee })];
    await faire('valider_attestation', { attestation: decidee });
    await faire('modifier_attestation', { attestation: modifiee, servicePrestataire: 'ESSAI C' });
    expect(await actions.confirmer(cartes[0].id, admin)).toMatchObject({ statut: 'ECHOUEE', resultat: expect.stringContaining('déjà validée') });
    expect(await actions.confirmer(cartes[1].id, admin)).toMatchObject({ statut: 'ECHOUEE', resultat: expect.stringContaining('Rien n’a été fait') });
    expect([await lire(decidee), await lire(modifiee)]).toMatchObject([{ etat: 'VALIDEE' }, { etat: 'EN_ATTENTE' }]);
  });

  it.each([['valider_attestation', {}], ['refuser_attestation', { motif: 'Autre' }]])('%s : décide sur la version de la carte, même changée au dernier instant', async (nom, suite) => {
    const id = await nouvelle();
    const carte = await proposer(nom, { attestation: id, ...suite });
    const { proposition } = await prisma.actionAssistant.findUniqueOrThrow({ where: { id: carte.id } });
    const { version } = proposition as { version: string };
    await faire('modifier_attestation', { attestation: id, servicePrestataire: 'ESSAI D' });
    const executer = outil(nom).executer as (valeurs: object, contexte: object, version: Date) => Promise<string>;
    await expect(executer({ attestation: id, ...suite }, { utilisateur: admin }, new Date(version))).rejects.toMatchObject({ status: 412 });
    expect(await lire(id)).toMatchObject({ etat: 'EN_ATTENTE' });
  });

  it('simule une utilisation une seule fois, pas avant la validation', async () => {
    const id = await nouvelle();
    await faire('valider_attestation', { attestation: id });
    expect(await refus('simuler_utilisation', { attestation: id, dateUtilisation: dans(-5) })).toEqual({ dateUtilisation: expect.stringContaining('antérieure à la validation') });
    const tard = await proposer('simuler_utilisation', { attestation: id, dateUtilisation: dans(60) });
    expect(lignes(tard)['Date d’utilisation']).toContain('après la fin de validité');
    expect(await faire('simuler_utilisation', { attestation: id, dateUtilisation: dans(2) })).toMatchObject({ statut: 'EXECUTEE' });
    expect(await actions.confirmer(tard.id, admin)).toMatchObject({ statut: 'ECHOUEE' });
    expect(await lire(id)).toMatchObject({ etat: 'UTILISEE', utiliseeLe: dans(2) });
    expect(await refus('simuler_utilisation', { attestation: id, dateUtilisation: dans(3) })).toEqual({ attestation: expect.stringContaining('est utilisée') });
  });
});

describe('Observation', () => {
  it('se demande avec le texte actuel, se change et s’efface', async () => {
    await prisma.beneficiaire.update({ where: { idp: '2-A' }, data: { observationIDP: 'Ancien' } });
    expect(await verifier('modifier_observation', { idpBeneficiaire: '2-A' })).toMatchObject({ demandes: ['observationIDP'], actuels: { observationIDP: 'Ancien' } });
    const carte = await proposer('modifier_observation', { idpBeneficiaire: '2-A', observationIDP: 'Nouveau' });
    expect(lignes(carte).Observation).toEqual(['Ancien', 'Nouveau']);
    expect(await actions.confirmer(carte.id, admin)).toMatchObject({ statut: 'EXECUTEE' });
    expect(await refus('modifier_observation', { idpBeneficiaire: '2-A', observationIDP: 'Nouveau' })).toEqual({ observationIDP: 'C’est déjà l’observation actuelle.' });
    expect(await faire('modifier_observation', { idpBeneficiaire: '2-A', observationIDP: '' })).toMatchObject({ statut: 'EXECUTEE', resultat: expect.stringContaining('effacée') });
    expect(await prisma.beneficiaire.findUniqueOrThrow({ where: { idp: '2-A' } })).toMatchObject({ observationIDP: null });
    expect(await refus('modifier_observation', { idpBeneficiaire: '2-A', observationIDP: '' })).toEqual({ observationIDP: 'Cette personne n’a pas d’observation.' });
  });
});

it('exige le droit d’agir et ceux de consulter', () => {
  const toutes = executeur.repartir(admin).map((o) => o.outil).filter((o) => o.genre === 'action');
  expect(toutes.map(({ nom, definitive }) => [nom, definitive ?? false])).toEqual([
    ['demander_attestation', false], ['modifier_attestation', false], ['valider_attestation', true], ['refuser_attestation', true],
    ['simuler_utilisation', true], ['modifier_observation', false],
  ]);
  for (const { nom, permissions, consulte } of toutes) {
    expect(outil(nom, avec(...permissions, ...consulte)).nom).toBe(nom);
    for (const absent of [...permissions, ...consulte]) {
      expect(() => outil(nom, avec(...CODES_PERMISSIONS.filter((code) => code !== absent)))).toThrow('un droit que vous n’avez pas');
    }
  }
});

it('dit au modèle les formats qu’il ne peut pas deviner', () => {
  const { description } = preparerAction(executeur.repartir(admin).map((o) => o.outil).filter((o) => o.genre === 'action'))!;
  expect(description).toContain('datePEC = Date, AAAA-MM-JJ');
  expect(description).toContain('attestation = Attestation, numéro ou nom de la personne');
  expect(description).toContain('observationIDP? = Observation, vide pour effacer');
});

it('prévient les autres comme la page, une fois par décision exécutée', async () => {
  const types = (await prisma.notification.findMany({ orderBy: { id: 'asc' } })).map(({ type }) => type);
  expect(types).toEqual(['ATTESTATION_VALIDEE', 'ATTESTATION_REFUSEE', 'ATTESTATION_REFUSEE', 'ATTESTATION_VALIDEE', 'ATTESTATION_VALIDEE']);
});
