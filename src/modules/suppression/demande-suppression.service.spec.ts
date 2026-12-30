import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import { ClsServiceManager } from 'nestjs-cls';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PrismaPGlite } from 'pglite-prisma-adapter';
import { NotificationService } from '../notification/notification.service.js';
import { PrismaClient } from '../../generated/prisma/client.js';
import { AuditContextService } from '../../infrastructure/audit/audit-context.service.js';
import { installerExtensions } from '../../infrastructure/prisma/prisma.service.js';
import type { PrismaService } from '../../infrastructure/prisma/prisma.service.js';
import { AgentRepository } from '../agent/repositories/agent.repository.js';
import { ReadAgentUseCase } from '../agent/use-cases/agent.read.js';
import { StructureOrganisationnelleRepository } from '../organizational-structure/repositories/structure-orga.repository.js';
import { DemandeSuppressionService } from './demande-suppression.service.js';
import {
  EntityPendingDeletionError,
  ParentUnavailableError,
} from '../../common/errors/soft-delete.errors.js';
import {
  DecisionInterditeError,
  DejaEnDemandeError,
  DemandeDejaTraiteeError,
  DemandePerimeeError,
  EncoreUtiliseError,
  FillesActivesError,
  LigneIntrouvableError,
  MotifObligatoireError,
} from './domain/suppression.errors.js';

const DOSSIER = join(process.cwd(), 'prisma', 'migrations');
const DEMANDEUR = 7;
const APPROBATEUR = 8;

let db: PGlite;
let prisma: PrismaClient & Record<string, any>;
let service: DemandeSuppressionService;

/** Statut brut en base ; `null` = ligne active. */
const statut = async (table: string, colonne: string, valeur: string | number) => {
  const { rows } = await db.query<{ s: string | null }>(
    `SELECT "suppressionStatut"::text AS s FROM ${table} WHERE ${colonne} = $1`,
    [valeur],
  );
  if (rows.length === 0) throw new Error(`${table} ${valeur} absente`);
  return rows[0].s;
};

let sequence = 0;
const suivant = () => ++sequence;

async function creerPersonne(nom: string) {
  return prisma.personne.create({
    data: { nom, prenom: 'Test', dateNaissance: new Date('1990-01-01'), sexe: 'MASCULIN' },
  });
}

/**
 * Respecte `chk_agent_affectation` : avec une structure, l'agent est actif et a une
 * fonction ; sans structure, il est retraité (ni structure ni fonction).
 */
async function creerAgent(options: { serviceID?: string; structureID?: string } = {}) {
  const affectation = options.structureID
    ? { agentType: 'AGENT_ACTIF' as const, fonction: 'Agent' }
    : { agentType: 'AGENT_RETRAITE' as const };
  const personne = await creerPersonne(`AGENT${suivant()}`);
  const matricule = 1000 + sequence;
  await prisma.agent.create({
    data: {
      id: personne.id,
      matricule,
      carteProfessionnellePath: 'carte.png',
      dateEntree: new Date('2020-01-01'),
      statutPEC: 'AGENT',
      ...affectation,
      ...options,
    },
  });
  return { id: personne.id, matricule };
}

async function creerConjoint(agentMatricule: number) {
  const personne = await creerPersonne(`CONJOINT${suivant()}`);
  await prisma.familleAgent.create({
    data: { id: personne.id, agentMatricule, carteSocialePath: 'carte.png' },
  });
  await prisma.conjoint.create({ data: { id: personne.id, numConjoint: 1 } });
  return personne.id;
}

async function creerBeneficiaire(id: number) {
  return prisma.beneficiaire.create({ data: { id, idp: `IDP-${id}` } });
}

async function creerPrestataire(lieuID: number, categorieID: number) {
  const n = suivant();
  return prisma.prestataire.create({
    data: {
      nom: `Clinique ${n}`,
      adresse: 'Antananarivo',
      statut: 'PRIVE',
      nif: `NIF-${n}`,
      stat: `STAT-${n}`,
      dateDebutConvention: new Date('2026-01-01'),
      dateFinConvention: new Date('2027-01-01'),
      conventionPath: 'convention.pdf',
      lieuID,
      categorieID,
    },
  });
}

/** Nature unique : l'index `attestations_doublon_uniq` refuse deux PEC identiques. */
async function creerAttestation(prestataireID: number, idpBeneficiaire: string) {
  return prisma.attestation.create({
    data: {
      naturePrestation: `Consultation ${suivant()}`,
      datePEC: new Date('2026-06-01'),
      prestataireID,
      idpBeneficiaire,
    },
  });
}

async function creerLieuAvecPrestataires(nombre: number) {
  const lieu = await prisma.lieu.create({ data: { nom: `Lieu ${suivant()}` } });
  const categorie = await prisma.categoriePrestataire.create({
    data: { nom: `Catégorie ${suivant()}` },
  });
  const prestataires = [];
  for (let i = 0; i < nombre; i += 1) {
    prestataires.push(await creerPrestataire(lieu.id, categorie.id));
  }
  return { lieu, categorie, prestataires };
}

const demander = (
  modele: Parameters<DemandeSuppressionService['demander']>[0]['modele'],
  identifiant: string | number,
  avecFilles = true,
) =>
  service.demander({
    modele,
    identifiant: String(identifiant),
    avecFilles,
    motif: 'Doublon',
    demandeurId: DEMANDEUR,
  });

beforeAll(async () => {
  db = new PGlite({ extensions: { btree_gist } });
  for (const migration of readdirSync(DOSSIER)
    .filter((nom) => !nom.endsWith('.toml'))
    .sort()) {
    await db.exec(readFileSync(join(DOSSIER, migration, 'migration.sql'), 'utf8'));
  }
  await db.exec(`SET TIME ZONE 'UTC'`);
  await db.exec(
    `INSERT INTO utilisateur.utilisateur (id, nom) VALUES (7, 'Demandeur'), (8, 'Approbateur')`,
  );
  prisma = installerExtensions(
    new PrismaClient({ adapter: new PrismaPGlite(db) }),
    new AuditContextService(ClsServiceManager.getClsService()),
  ) as PrismaClient & Record<string, any>;
  service = new DemandeSuppressionService(prisma as unknown as PrismaService);
}, 60_000);

afterAll(async () => {
  await prisma?.$disconnect();
  await db?.close();
});

describe('arbre d’une demande', () => {
  it('agent avec filles : regroupement, famille, bénéficiaires et attestations', async () => {
    const agent = await creerAgent();
    const conjoint = await creerConjoint(agent.matricule);
    const beneficiaire = await creerBeneficiaire(agent.id);
    const { prestataires } = await creerLieuAvecPrestataires(1);
    await creerAttestation(prestataires[0].id, beneficiaire.idp);

    const arbre = await service.apercu('agent', String(agent.id), true);
    const resume = arbre.map((e) => `${e.role}:${e.modele}:${e.identifiant}`);

    expect(resume).toEqual(
      expect.arrayContaining([
        `RACINE:agent:${agent.id}`,
        `REGROUPEMENT:personne:${agent.id}`,
        `FILLE:conjoint:${conjoint}`,
        `REGROUPEMENT:familleAgent:${conjoint}`,
        `REGROUPEMENT:personne:${conjoint}`,
        `FILLE:beneficiaire:${agent.id}`,
        expect.stringMatching(/^FILLE:attestation:\d+$/),
      ]),
    );
    expect(arbre[0].libelle).toContain(`matricule ${agent.matricule}`);
    expect(arbre.find((e) => e.modele === 'conjoint')?.parent).toBe(`agent:${agent.id}`);
  });

  it('sans filles : refuse et liste les éléments dépendants', async () => {
    const agent = await creerAgent();
    await creerConjoint(agent.matricule);

    const erreur = await service
      .apercu('agent', String(agent.id), false)
      .catch((e: unknown) => e);
    expect(erreur).toBeInstanceOf(FillesActivesError);
    expect((erreur as FillesActivesError).details?.filles).toEqual([
      expect.objectContaining({ modele: 'conjoint', type: 'Conjoint' }),
    ]);
  });

  it('sans filles : les tables de regroupement suivent toujours', async () => {
    const agent = await creerAgent();
    const arbre = await service.apercu('agent', String(agent.id), false);
    expect(arbre.map((e) => `${e.role}:${e.modele}`)).toEqual([
      'RACINE:agent',
      'REGROUPEMENT:personne',
    ]);
  });

  it('ignore les filles déjà supprimées (une fille supprimée ne bloque plus le parent)', async () => {
    const { categorie, prestataires } = await creerLieuAvecPrestataires(2);
    const premiere = await demander('prestataire', prestataires[0].id);
    await service.approuver(premiere.id, APPROBATEUR);

    const arbre = await service.apercu('categoriePrestataire', String(categorie.id), true);
    expect(
      arbre.filter((e) => e.modele === 'prestataire').map((e) => e.identifiant),
    ).toEqual([String(prestataires[1].id)]);
  });

  it('ligne absente ou déjà supprimée : introuvable', async () => {
    await expect(service.apercu('lieu', '999999', true)).rejects.toBeInstanceOf(
      LigneIntrouvableError,
    );
  });
});

describe('demande', () => {
  it('passe toute la cascade en attente et trace le demandeur', async () => {
    const { categorie, prestataires } = await creerLieuAvecPrestataires(2);
    const demande = await demander('categoriePrestataire', categorie.id);

    expect(demande).toMatchObject({
      racineModele: 'categoriePrestataire',
      racineIdentifiant: String(categorie.id),
      avecFilles: true,
      motif: 'Doublon',
      statut: 'EN_ATTENTE',
      demandeeParId: DEMANDEUR,
      decideeParId: null,
    });
    expect(demande.elements).toHaveLength(3);
    expect(await statut('pec.categories_prestataire', 'id', categorie.id)).toBe('en_attente');
    for (const p of prestataires) {
      expect(await statut('pec.prestataires', 'id', p.id)).toBe('en_attente');
    }
  });

  it('une ligne ne peut appartenir qu’à une seule demande', async () => {
    const agent = await creerAgent();
    const conjoint = await creerConjoint(agent.matricule);
    const demande = await demander('agent', agent.id);

    const erreur = await demander('conjoint', conjoint).catch((e: unknown) => e);
    expect(erreur).toBeInstanceOf(DejaEnDemandeError);
    expect((erreur as DejaEnDemandeError).details).toEqual({ demandeId: demande.id });

    await expect(demander('agent', agent.id)).rejects.toBeInstanceOf(DejaEnDemandeError);
  });

  it('la base refuse aussi un doublon d’élément actif', async () => {
    const lieu = await prisma.lieu.create({ data: { nom: 'Index' } });
    const demande = await demander('lieu', lieu.id);
    await expect(
      db.query(
        `INSERT INTO suppression.elements_demande_suppression
           (demande_id, modele, identifiant, role, libelle)
         VALUES ($1, 'lieu', $2, 'racine', 'x')`,
        [demande.id, String(lieu.id)],
      ),
    ).rejects.toThrow(/elements_demande_suppression_ligne_active_key/);
  });

  it('D21 : refuse de supprimer un lieu encore utilisé, même avec filles', async () => {
    const { lieu, prestataires } = await creerLieuAvecPrestataires(2);
    for (const avecFilles of [true, false]) {
      const erreur = await demander('lieu', lieu.id, avecFilles).catch((e: unknown) => e);
      expect(erreur).toBeInstanceOf(EncoreUtiliseError);
      expect((erreur as EncoreUtiliseError).message).toMatch(/sert encore à 2 prestataire/);
    }
    await expect(service.apercu('lieu', String(lieu.id), true)).rejects.toBeInstanceOf(
      EncoreUtiliseError,
    );
    expect(await statut('pec.lieux', 'id', lieu.id)).toBeNull();
    expect(await statut('pec.prestataires', 'id', prestataires[0].id)).toBeNull();
  });

  it('D21 : un lieu libéré de ses prestataires peut être supprimé', async () => {
    const { lieu, prestataires } = await creerLieuAvecPrestataires(1);
    const retrait = await demander('prestataire', prestataires[0].id);
    await service.approuver(retrait.id, APPROBATEUR);
    await expect(demander('lieu', lieu.id)).resolves.toMatchObject({ statut: 'EN_ATTENTE' });
  });

  it.each([
    ['agence', 'AG-B', 'AGENCE'],
    ['direction', 'DIR-B', 'DIRECTION'],
  ] as const)('SUP-2 : refuse %s tant que des agents y sont rattachés', async (modele, code, type) => {
    await prisma.structureOrganisationnelle.create({
      data: { id: code, structureOrganisationnelleType: type },
    });
    if (modele === 'agence') await prisma.agence.create({ data: { codeAgence: code, nomAgence: code } });
    else await prisma.direction.create({ data: { codeDirection: code, nom: code } });
    const agent = await creerAgent({ structureID: code });

    for (const essai of [demander(modele, code), service.apercu(modele, code, true)]) {
      const erreur = await essai.catch((e: unknown) => e);
      expect(erreur).toBeInstanceOf(EncoreUtiliseError);
      expect((erreur as Error).message).toContain(`matricule ${agent.matricule}`);
    }
    expect(await statut('personnel.structure_organisationnelle', 'id', code)).toBeNull();

    // L'agent supprimé garde sa référence : il ne bloque ni la demande ni l'approbation.
    const depart = await demander('agent', agent.id);
    await expect(demander(modele, code)).rejects.toBeInstanceOf(EncoreUtiliseError);
    await service.approuver(depart.id, APPROBATEUR);
    const demande = await demander(modele, code);

    // Demande faite avant ce contrôle : l'approbation refuse au lieu d'échouer en base.
    const tardif = await creerAgent();
    await db.query(
      `UPDATE personnel.agents SET agent_type = 'agent_actif', fonction = 'Agent', structure_orga_id = $1 WHERE id = $2`,
      [code, tardif.id],
    );
    await expect(service.approuver(demande.id, APPROBATEUR)).rejects.toBeInstanceOf(EncoreUtiliseError);
    await db.query(
      `UPDATE personnel.agents SET agent_type = 'agent_retraite', fonction = NULL, structure_orga_id = NULL WHERE id = $1`,
      [tardif.id],
    );
    await expect(service.approuver(demande.id, APPROBATEUR)).resolves.toMatchObject({
      statut: 'APPROUVEE',
    });
  });

  it('SUP-1 : une structure en attente est masquée, ses agents restent lisibles', async () => {
    await prisma.structureOrganisationnelle.createMany({
      data: [
        { id: 'DIR-M', structureOrganisationnelleType: 'DIRECTION' },
        { id: 'AG-M', structureOrganisationnelleType: 'AGENCE' },
      ],
    });
    const masque = await creerAgent({ structureID: 'DIR-M' });
    const visible = await creerAgent({ structureID: 'AG-M' });
    await db.query(
      `UPDATE personnel.structure_organisationnelle SET "suppressionStatut" = 'en_attente' WHERE id = 'DIR-M'`,
    );
    const lecture = new ReadAgentUseCase(
      new AgentRepository(prisma as unknown as PrismaService),
      new StructureOrganisationnelleRepository(prisma as unknown as PrismaService),
    );

    const parMatricule = new Map((await lecture.findAll()).map((a) => [a.matricule, a]));
    expect(parMatricule.get(masque.matricule)).toMatchObject({
      structureID: null,
      backOfficeFrontOffice: 'DIRECTION',
    });
    expect(parMatricule.get(visible.matricule)).toMatchObject({
      structureID: 'AG-M',
      backOfficeFrontOffice: 'AGENCE',
    });
    expect((await lecture.findByMatricule(masque.matricule)).structureID).toBeNull();
    expect(await lecture.findByFilter({ codeDirection: 'DIR-M' })).toEqual([]);
  });

  it('avec filles par défaut', async () => {
    const { categorie } = await creerLieuAvecPrestataires(1);
    const demande = await service.demander({
      modele: 'categoriePrestataire',
      identifiant: String(categorie.id),
      motif: 'Fermeture',
      demandeurId: DEMANDEUR,
    });
    expect(demande.avecFilles).toBe(true);
    expect(demande.elements.map((e) => e.role).sort()).toEqual(['FILLE', 'RACINE']);
  });

  it('exige un motif', async () => {
    const lieu = await prisma.lieu.create({ data: { nom: 'Sans motif' } });
    await expect(
      service.demander({
        modele: 'lieu',
        identifiant: String(lieu.id),
        avecFilles: true,
        motif: '  ',
        demandeurId: DEMANDEUR,
      }),
    ).rejects.toBeInstanceOf(MotifObligatoireError);
  });
});

describe('décision', () => {
  it('approbation : supprime tout en une fois et trace l’approbateur', async () => {
    const { prestataires } = await creerLieuAvecPrestataires(1);
    const demande = await demander('prestataire', prestataires[0].id);

    const decidee = await service.approuver(demande.id, APPROBATEUR);

    expect(decidee).toMatchObject({
      statut: 'APPROUVEE',
      decideeParId: APPROBATEUR,
      commentaireDecision: null,
    });
    expect(decidee.decideeLe).toBeInstanceOf(Date);
    expect(decidee.elements.every((e) => !e.active)).toBe(true);
    expect(await statut('pec.prestataires', 'id', prestataires[0].id)).toBe('rejete');
  });

  it('le demandeur ne peut pas approuver ni rejeter sa propre demande', async () => {
    const lieu = await prisma.lieu.create({ data: { nom: 'Soi-même' } });
    const demande = await demander('lieu', lieu.id);
    await expect(service.approuver(demande.id, DEMANDEUR)).rejects.toBeInstanceOf(
      DecisionInterditeError,
    );
    await expect(service.rejeter(demande.id, DEMANDEUR)).rejects.toBeInstanceOf(
      DecisionInterditeError,
    );
    expect(await statut('pec.lieux', 'id', lieu.id)).toBe('en_attente');
  });

  it('rejet : tout redevient actif, et une nouvelle demande est possible', async () => {
    const { categorie, prestataires } = await creerLieuAvecPrestataires(1);
    const demande = await demander('categoriePrestataire', categorie.id);

    await expect(
      service.rejeter(demande.id, APPROBATEUR, 'Encore utilisé'),
    ).resolves.toMatchObject({
      statut: 'REJETEE',
      commentaireDecision: 'Encore utilisé',
    });

    expect(await statut('pec.categories_prestataire', 'id', categorie.id)).toBeNull();
    expect(await statut('pec.prestataires', 'id', prestataires[0].id)).toBeNull();
    await expect(demander('categoriePrestataire', categorie.id)).resolves.toMatchObject({ statut: 'EN_ATTENTE' });
  });

  it('annulation : réservée au demandeur', async () => {
    const lieu = await prisma.lieu.create({ data: { nom: 'Annulation' } });
    const demande = await demander('lieu', lieu.id);
    await expect(service.annuler(demande.id, APPROBATEUR)).rejects.toBeInstanceOf(
      DecisionInterditeError,
    );
    await expect(service.annuler(demande.id, DEMANDEUR)).resolves.toMatchObject({
      statut: 'ANNULEE',
      decideeParId: DEMANDEUR,
    });
    expect(await statut('pec.lieux', 'id', lieu.id)).toBeNull();
  });

  it('une demande traitée ne peut plus être décidée', async () => {
    const lieu = await prisma.lieu.create({ data: { nom: 'Deux fois' } });
    const demande = await demander('lieu', lieu.id);
    await service.approuver(demande.id, APPROBATEUR);
    await expect(service.rejeter(demande.id, APPROBATEUR)).rejects.toBeInstanceOf(
      DemandeDejaTraiteeError,
    );
  });

  it('demande périmée : une fille ajoutée depuis bloque l’approbation', async () => {
    const { lieu, categorie } = await creerLieuAvecPrestataires(1);
    const demande = await demander('categoriePrestataire', categorie.id);
    // L'application refuse désormais ce rattachement : on simule une écriture
    // hors application (script, autre client SQL).
    await db.query(
      `INSERT INTO pec.prestataires (nom, adresse, status_prestataire, nif, stat,
         dt_debut_convention, dt_fin_convention, convention_path,
         lieu_id, categorie_id)
       VALUES ('Intrus', 'a', 'privee', 'NIF-INTRUS', 'STAT-INTRUS',
         '2026-01-01', '2027-01-01', 'c.pdf', $1, $2)`,
      [lieu.id, categorie.id],
    );

    await expect(service.approuver(demande.id, APPROBATEUR)).rejects.toBeInstanceOf(
      DemandePerimeeError,
    );
    expect(await statut('pec.categories_prestataire', 'id', categorie.id)).toBe('en_attente');
  });

  it('détache les agents d’un service supprimé', async () => {
    await prisma.structureOrganisationnelle.create({
      data: { id: 'DIR-T', structureOrganisationnelleType: 'DIRECTION' },
    });
    await prisma.direction.create({ data: { codeDirection: 'DIR-T', nom: 'Direction test' } });
    await prisma.service.create({
      data: { codeService: 'SRV-T', nom: 'Service test', codeDirection: 'DIR-T' },
    });
    const agent = await creerAgent({ serviceID: 'SRV-T', structureID: 'DIR-T' });

    const demande = await demander('service', 'SRV-T');
    expect(demande.elements.map((e) => e.modele)).toEqual(['service']);
    await service.approuver(demande.id, APPROBATEUR);

    const { rows } = await db.query<{ code_service: string | null }>(
      `SELECT code_service FROM personnel.agents WHERE id = $1`,
      [agent.id],
    );
    expect(rows[0].code_service).toBeNull();
    expect(await statut('personnel.agents', 'id', agent.id)).toBeNull();
  });

  it('direction : structure organisationnelle toujours entraînée, services sur choix', async () => {
    await prisma.structureOrganisationnelle.create({
      data: { id: 'DIR-U', structureOrganisationnelleType: 'DIRECTION' },
    });
    await prisma.direction.create({ data: { codeDirection: 'DIR-U', nom: 'Direction U' } });
    await prisma.service.create({
      data: { codeService: 'SRV-U', nom: 'Service U', codeDirection: 'DIR-U' },
    });

    await expect(service.apercu('direction', 'DIR-U', false)).rejects.toBeInstanceOf(
      FillesActivesError,
    );
    const arbre = await service.apercu('direction', 'DIR-U', true);
    expect(arbre.map((e) => `${e.role}:${e.modele}`)).toEqual([
      'RACINE:direction',
      'REGROUPEMENT:structureOrganisationnelle',
      'FILLE:service',
    ]);
  });
});

describe('lignes en attente et parents indisponibles', () => {
  it('une ligne en attente disparaît des listes', async () => {
    const lieu = await prisma.lieu.create({ data: { nom: 'Caché' } });
    await demander('lieu', lieu.id);
    const ids = (await prisma.lieu.findMany()).map((l: { id: number }) => l.id);
    expect(ids).not.toContain(lieu.id);
    expect(await prisma.lieu.count({ where: { id: lieu.id } })).toBe(0);
  });

  it('lecture ou écriture directe : 409 avec le numéro de la demande', async () => {
    const lieu = await prisma.lieu.create({ data: { nom: 'Verrouillé' } });
    const demande = await demander('lieu', lieu.id);

    const lecture = await prisma.lieu
      .findUnique({ where: { id: lieu.id } })
      .catch((e: unknown) => e);
    expect(lecture).toBeInstanceOf(EntityPendingDeletionError);
    expect((lecture as EntityPendingDeletionError).details).toEqual({
      demandeId: demande.id,
    });
    await expect(
      prisma.lieu.update({ where: { id: lieu.id }, data: { nom: 'x' } }),
    ).rejects.toBeInstanceOf(EntityPendingDeletionError);
  });

  it('une ligne supprimée est simplement introuvable', async () => {
    const lieu = await prisma.lieu.create({ data: { nom: 'Parti' } });
    const demande = await demander('lieu', lieu.id);
    await service.approuver(demande.id, APPROBATEUR);
    await expect(prisma.lieu.findUnique({ where: { id: lieu.id } })).resolves.toBeNull();
  });

  it('refuse de créer une ligne sous un parent en attente ou supprimé', async () => {
    const enAttente = await creerLieuAvecPrestataires(0);
    const demande = await demander('lieu', enAttente.lieu.id);
    const erreur = await creerPrestataire(enAttente.lieu.id, enAttente.categorie.id).catch(
      (e: unknown) => e,
    );
    expect(erreur).toBeInstanceOf(ParentUnavailableError);
    expect((erreur as ParentUnavailableError).details).toEqual({
      parent: 'Lieu',
      demandeId: demande.id,
    });

    await service.approuver(demande.id, APPROBATEUR);
    await expect(
      creerPrestataire(enAttente.lieu.id, enAttente.categorie.id),
    ).rejects.toBeInstanceOf(ParentUnavailableError);
  });

  it('modifier une ligne sans changer son parent en attente reste possible', async () => {
    await prisma.structureOrganisationnelle.create({
      data: { id: 'DIR-V', structureOrganisationnelleType: 'DIRECTION' },
    });
    await prisma.direction.create({ data: { codeDirection: 'DIR-V', nom: 'Direction V' } });
    await prisma.service.create({
      data: { codeService: 'SRV-V1', nom: 'V1', codeDirection: 'DIR-V' },
    });
    await prisma.service.create({
      data: { codeService: 'SRV-V2', nom: 'V2', codeDirection: 'DIR-V' },
    });
    const agent = await creerAgent({ serviceID: 'SRV-V1', structureID: 'DIR-V' });
    await demander('service', 'SRV-V1');
    await demander('service', 'SRV-V2');

    await expect(
      prisma.agent.update({
        where: { id: agent.id },
        data: { fonction: 'Comptable', serviceID: 'SRV-V1' },
      }),
    ).resolves.toMatchObject({ fonction: 'Comptable' });
    await expect(
      prisma.agent.update({ where: { id: agent.id }, data: { serviceID: 'SRV-V2' } }),
    ).rejects.toBeInstanceOf(ParentUnavailableError);
  });
});

describe('relations chargées (S4)', () => {
  it('include : les lignes en attente ou supprimées n’apparaissent pas', async () => {
    const { lieu, prestataires } = await creerLieuAvecPrestataires(3);
    const enAttente = await demander('prestataire', prestataires[0].id);
    const supprime = await demander('prestataire', prestataires[1].id);
    await service.approuver(supprime.id, APPROBATEUR);

    const charge = await prisma.lieu.findUnique({
      where: { id: lieu.id },
      include: { prestataires: true },
    });
    expect(charge.prestataires.map((p: any) => p.id)).toEqual([prestataires[2].id]);
    expect(enAttente.statut).toBe('EN_ATTENTE');
  });

  it('pagination : le filtre est appliqué en SQL, avant take', async () => {
    const { lieu, prestataires } = await creerLieuAvecPrestataires(3);
    await demander('prestataire', prestataires[0].id);

    const charge = await prisma.lieu.findUnique({
      where: { id: lieu.id },
      include: { prestataires: { orderBy: { id: 'asc' }, take: 2 } },
    });
    expect(charge.prestataires.map((p: any) => p.id)).toEqual([
      prestataires[1].id,
      prestataires[2].id,
    ]);
  });

  it('select imbriqué : filtre sans exposer le statut', async () => {
    const { lieu, prestataires } = await creerLieuAvecPrestataires(2);
    await demander('prestataire', prestataires[0].id);

    const [charge] = await prisma.lieu.findMany({
      where: { id: lieu.id },
      select: { nom: true, prestataires: { select: { nom: true } } },
    });
    expect(charge.prestataires).toEqual([{ nom: prestataires[1].nom }]);
  });

  it('relation simple vers une ligne en attente : null', async () => {
    await prisma.structureOrganisationnelle.create({
      data: { id: 'DIR-S4', structureOrganisationnelleType: 'DIRECTION' },
    });
    await prisma.direction.create({ data: { codeDirection: 'DIR-S4', nom: 'Direction S4' } });
    await prisma.service.create({
      data: { codeService: 'SRV-S4', nom: 'Service S4', codeDirection: 'DIR-S4' },
    });
    const agent = await creerAgent({ serviceID: 'SRV-S4', structureID: 'DIR-S4' });
    await demander('service', 'SRV-S4');

    const charge = await prisma.agent.findUnique({
      where: { matricule: agent.matricule },
      include: { service: true },
    });
    expect(charge.service).toBeNull();
  });

  it('imbrication sur plusieurs niveaux', async () => {
    const { lieu, prestataires } = await creerLieuAvecPrestataires(1);
    const agent = await creerAgent();
    await creerBeneficiaire(agent.id);
    const gardee = await creerAttestation(prestataires[0].id, `IDP-${agent.id}`);
    const cachee = await creerAttestation(prestataires[0].id, `IDP-${agent.id}`);
    await demander('attestation', cachee.id);

    const charge = await prisma.lieu.findUnique({
      where: { id: lieu.id },
      include: { prestataires: { include: { attestations: true } } },
    });
    expect(charge.prestataires[0].attestations.map((a: any) => a.id)).toEqual([gardee.id]);
  });
});

describe('unicité hors lignes supprimées (S5)', () => {
  const recreer = (source: { nif: string; stat: string; lieuID: number; categorieID: number }) =>
    prisma.prestataire.create({
      data: {
        nom: 'Clinique recréée',
        adresse: 'Antananarivo',
        statut: 'PRIVE',
        nif: source.nif,
        stat: source.stat,
        dateDebutConvention: new Date('2026-01-01'),
        dateFinConvention: new Date('2027-01-01'),
        conventionPath: 'convention.pdf',
        lieuID: source.lieuID,
        categorieID: source.categorieID,
      },
    });

  it('un prestataire supprimé libère son NIF et son STAT', async () => {
    const { prestataires } = await creerLieuAvecPrestataires(1);
    const demande = await demander('prestataire', prestataires[0].id);
    await service.approuver(demande.id, APPROBATEUR);

    const recree = await recreer(prestataires[0]);
    expect(recree.nif).toBe(prestataires[0].nif);
  });

  it('en attente, le NIF reste pris : la demande peut encore être rejetée', async () => {
    const { prestataires } = await creerLieuAvecPrestataires(1);
    await demander('prestataire', prestataires[0].id);

    await expect(recreer(prestataires[0])).rejects.toMatchObject({ code: 'P2002' });
  });

  it('deux prestataires actifs ne partagent toujours pas un NIF', async () => {
    const { prestataires } = await creerLieuAvecPrestataires(1);
    await expect(recreer(prestataires[0])).rejects.toMatchObject({ code: 'P2002' });
  });
});

describe('reprise des demandes de l’ancien circuit', () => {
  it('chaque ligne déjà en attente devient une demande du compte système', async () => {
    const base = new PGlite({ extensions: { btree_gist } });
    const migrations = readdirSync(DOSSIER)
      .filter((nom) => !nom.endsWith('.toml'))
      .sort();
    const reprise = migrations.findIndex((nom) => nom.endsWith('reprise_demandes_suppression'));
    for (const migration of migrations.slice(0, reprise)) {
      await base.exec(readFileSync(join(DOSSIER, migration, 'migration.sql'), 'utf8'));
    }
    await base.exec(`
      INSERT INTO pec.lieux (nom, "suppressionStatut") VALUES ('Ancien', 'en_attente'), ('Actif', NULL);
    `);
    await base.exec(readFileSync(join(DOSSIER, migrations[reprise], 'migration.sql'), 'utf8'));

    const { rows } = await base.query<Record<string, unknown>>(`
      SELECT d.racine_modele, d.demandee_par, d.statut::text, e.role::text, e.active
        FROM suppression.demandes_suppression d
        JOIN suppression.elements_demande_suppression e ON e.demande_id = d.id`);
    expect(rows).toEqual([
      {
        racine_modele: 'lieu',
        demandee_par: 0,
        statut: 'en_attente',
        role: 'racine',
        active: true,
      },
    ]);
    await base.close();
  }, 60_000);
});

describe('notifications des demandes', () => {
  it('écrit la demande et la décision dans la transaction de l’action', async () => {
    await db.exec(`
      INSERT INTO securite.roles (id, code, nom, created_by, updated_by) VALUES (900, 'APPRO', 'Approbateurs', 8, 8)
        ON CONFLICT DO NOTHING;
      INSERT INTO securite.role_permissions (role_id, permission_id)
        SELECT 900, id FROM securite.permissions WHERE code = 'suppression.approuver' ON CONFLICT DO NOTHING;
      INSERT INTO securite.utilisateur_roles (utilisateur_id, role_id) VALUES (${APPROBATEUR}, 900) ON CONFLICT DO NOTHING;
    `);
    const publier = vi.fn();
    const notifications = new NotificationService(prisma as unknown as PrismaService, {
      declencher: publier,
    } as never);
    const avecNotifications = new DemandeSuppressionService(
      prisma as unknown as PrismaService,
      undefined,
      notifications,
    );
    const lieu = await prisma.lieu.create({ data: { nom: 'À notifier' } });

    const demande = await avecNotifications.demander({
      modele: 'lieu', identifiant: String(lieu.id), motif: 'Doublon', demandeurId: DEMANDEUR,
    });
    await avecNotifications.rejeter(demande.id, APPROBATEUR, 'Encore utilisé');

    const ecrites = await prisma.notification.findMany({
      where: { ressourceId: String(demande.id), ressourceType: 'demande-suppression' },
      include: { destinataires: { select: { utilisateurId: true } } },
      orderBy: { id: 'asc' },
    });
    expect(ecrites.map((n) => [n.type, n.destinataires.map((d) => d.utilisateurId)])).toEqual([
      ['SUPPRESSION_DEMANDEE', [APPROBATEUR]],
      ['SUPPRESSION_REJETEE', [DEMANDEUR]],
    ]);
    expect(ecrites[1].message).toBe('Approbateur a rejeté la suppression de « À notifier » : Encore utilisé.');
    expect(publier).toHaveBeenCalledTimes(2);
  });

  it('une décision refusée n’écrit aucune notification', async () => {
    const notifications = new NotificationService(prisma as unknown as PrismaService, {
      declencher: vi.fn(),
    } as never);
    const avecNotifications = new DemandeSuppressionService(prisma as unknown as PrismaService, undefined, notifications);
    const lieu = await prisma.lieu.create({ data: { nom: 'Refus' } });
    const demande = await avecNotifications.demander({
      modele: 'lieu', identifiant: String(lieu.id), motif: 'Doublon', demandeurId: DEMANDEUR,
    });
    await expect(avecNotifications.approuver(demande.id, DEMANDEUR)).rejects.toBeInstanceOf(DecisionInterditeError);
    expect(
      await prisma.notification.count({
        where: { ressourceId: String(demande.id), type: { not: 'SUPPRESSION_DEMANDEE' } },
      }),
    ).toBe(0);
  });
});
