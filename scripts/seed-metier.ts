/**
 * Seed des tables métier (personnel, identifiant, pec) pour la base de développement.
 *
 * - Rejouable : chaque ligne passe par un upsert sur sa clé naturelle.
 * - Déterministe : générateur pseudo-aléatoire à graine fixe.
 * - Journalisé : chaque transaction fixe `journal.action` et `journal.acteur`
 *   (0 = utilisateur technique SYSTEME), lus par le trigger du journal.
 * - `--reset` vide d'abord les tables métier (refusé si NODE_ENV=production).
 */
import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma, PrismaClient } from '../src/generated/prisma/client.js';
import {
  AgentType,
  Sexe,
  StatutAttestation,
  StatutPEC,
  StatutPrestataire,
  StructureOrganisationnelleType,
  SuppressionStatut,
} from '../src/generated/prisma/enums.js';

const SYSTEME = 0;

// ---------------------------------------------------------------------------
// Générateur déterministe (mulberry32)
// ---------------------------------------------------------------------------
let graine = 20261221;
function aleatoire(): number {
  graine = (graine + 0x6d2b79f5) | 0;
  let t = graine;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const entier = (min: number, max: number) => min + Math.floor(aleatoire() * (max - min + 1));
const choisir = <T>(liste: readonly T[]): T => liste[entier(0, liste.length - 1)];
const date = (annee: number, mois: number, jour: number) => new Date(Date.UTC(annee, mois - 1, jour));
const ilYa = (jours: number) => new Date(Date.now() - jours * 86_400_000);

// ---------------------------------------------------------------------------
// Référentiels
// ---------------------------------------------------------------------------
const NOMS = [
  'RAKOTO', 'RABE', 'RASOA', 'RANDRIA', 'RAZAFY', 'RAKOTOMALALA', 'ANDRIANARISOA',
  'RAHARIMANANA', 'RAMAROSON', 'RANDRIANASOLO', 'RAZAFINDRAKOTO', 'RAVELOJAONA',
  'RASOLOFO', 'ANDRIAMAHEFA', 'RAJAONARIVELO', 'RAKOTONIRINA',
];
const PRENOMS_H = ['Hery', 'Tiana', 'Fanja', 'Mamy', 'Haja', 'Toky', 'Fidy', 'Njaka', 'Rivo', 'Andry', 'Solofo', 'Tahina'];
const PRENOMS_F = ['Voahangy', 'Lalao', 'Hanta', 'Mialy', 'Fara', 'Nirina', 'Onja', 'Volana', 'Tsiry', 'Hasina', 'Soa', 'Bodo'];

const DIRECTIONS = [
  { code: 'DG', nom: 'Direction Générale', services: [['DG-SEC', 'Secrétariat général'], ['DG-AUD', 'Audit interne']] },
  { code: 'DRH', nom: 'Direction des Ressources Humaines', services: [['DRH-PAIE', 'Paie'], ['DRH-SOC', 'Affaires sociales'], ['DRH-FORM', 'Formation']] },
  { code: 'DSI', nom: "Direction des Systèmes d'Information", services: [['DSI-DEV', 'Développement'], ['DSI-INF', 'Infrastructure']] },
  { code: 'DAF', nom: 'Direction Administrative et Financière', services: [['DAF-CPT', 'Comptabilité'], ['DAF-ACH', 'Achats'], ['DAF-TRE', 'Trésorerie']] },
] as const;

const AGENCES = [
  ['AG-TNR', 'Agence Antananarivo'], ['AG-TMM', 'Agence Toamasina'], ['AG-MJN', 'Agence Mahajanga'],
  ['AG-FIA', 'Agence Fianarantsoa'], ['AG-TLE', 'Agence Toliara'], ['AG-DIE', 'Agence Antsiranana'],
  ['AG-ABE', 'Agence Antsirabe'], ['AG-MOR', 'Agence Morondava'],
] as const;

const CATEGORIES_AGENT = ['I', 'II', 'III', 'IV', 'HC', 'CADRE'];
const LIEUX = ['Antananarivo', 'Toamasina', 'Mahajanga', 'Fianarantsoa', 'Toliara', 'Antsirabe'];
const CATEGORIES_PRESTATAIRE = ['Hôpital', 'Clinique', 'Pharmacie', 'Laboratoire', 'Cabinet dentaire'];
const NATURES = ['Consultation', 'Hospitalisation', 'Analyses biologiques', 'Radiologie', 'Soins dentaires', 'Médicaments', 'Chirurgie'];
const FONCTIONS = ['Assistant', 'Comptable', 'Développeur', 'Gestionnaire', 'Technicien', 'Chargé d’études', 'Secrétaire'];

// ---------------------------------------------------------------------------
// Exécution
// ---------------------------------------------------------------------------
type Tx = Prisma.TransactionClient;

async function etape<T>(prisma: PrismaClient, action: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT set_config('journal.action', ${action}, true),
                                  set_config('journal.acteur', ${String(SYSTEME)}, true)`;
      return fn(tx);
    },
    { timeout: 120_000 },
  );
}

async function reinitialiser(prisma: PrismaClient): Promise<void> {
  if (process.env.NODE_ENV === 'production') throw new Error('--reset interdit en production.');
  await etape(prisma, 'Seed métier : réinitialisation', async (tx) => {
    await tx.attestation.deleteMany();
    await tx.prestataire.deleteMany();
    await tx.lieu.deleteMany();
    await tx.categoriePrestataire.deleteMany();
    await tx.beneficiaire.deleteMany();
    await tx.conjoint.deleteMany();
    await tx.enfant.deleteMany();
    await tx.familleAgent.deleteMany();
    await tx.agent.deleteMany();
    await tx.personne.deleteMany();
    await tx.service.deleteMany();
    await tx.direction.deleteMany();
    await tx.agence.deleteMany();
    await tx.structureOrganisationnelle.deleteMany();
    await tx.categorieAgent.deleteMany();
  });
  console.log('Tables métier vidées.');
}

async function seedOrganisation(prisma: PrismaClient): Promise<void> {
  await etape(prisma, 'Seed métier : organisation', async (tx) => {
    for (const d of DIRECTIONS) {
      await tx.structureOrganisationnelle.upsert({
        where: { id: d.code }, update: {},
        create: { id: d.code, structureOrganisationnelleType: StructureOrganisationnelleType.DIRECTION },
      });
      await tx.direction.upsert({ where: { codeDirection: d.code }, update: { nom: d.nom }, create: { codeDirection: d.code, nom: d.nom } });
      for (const [code, nom] of d.services) {
        await tx.service.upsert({ where: { codeService: code }, update: { nom }, create: { codeService: code, nom, codeDirection: d.code } });
      }
    }
    for (const [code, nom] of AGENCES) {
      await tx.structureOrganisationnelle.upsert({
        where: { id: code }, update: {},
        create: { id: code, structureOrganisationnelleType: StructureOrganisationnelleType.AGENCE },
      });
      await tx.agence.upsert({ where: { codeAgence: code }, update: { nomAgence: nom }, create: { codeAgence: code, nomAgence: nom } });
    }
    for (const code of CATEGORIES_AGENT) {
      await tx.categorieAgent.upsert({ where: { codeCategory: code }, update: {}, create: { codeCategory: code } });
    }
  });
}

function personneAleatoire(ageMin: number, ageMax: number, sexe?: Sexe) {
  const s = sexe ?? (aleatoire() < 0.5 ? Sexe.MASCULIN : Sexe.FEMININ);
  return {
    nom: choisir(NOMS),
    prenom: choisir(s === Sexe.MASCULIN ? PRENOMS_H : PRENOMS_F),
    sexe: s,
    dateNaissance: date(2026 - entier(ageMin, ageMax), entier(1, 12), entier(1, 28)),
  };
}

/** Crée ou retrouve la personne d'un bénéficiaire (clé naturelle : idp). */
async function personneParIdp(tx: Tx, idp: string, data: ReturnType<typeof personneAleatoire>): Promise<number> {
  const existant = await tx.beneficiaire.findUnique({ where: { idp }, select: { id: true } });
  if (existant) return existant.id;
  const personne = await tx.personne.create({ data });
  await tx.beneficiaire.create({ data: { id: personne.id, idp } });
  return personne.id;
}

async function seedAgentsEtFamilles(prisma: PrismaClient): Promise<void> {
  const services = DIRECTIONS.flatMap((d) => d.services.map(([code]) => ({ code, direction: d.code })));
  let numBeneficiaire = 0;
  const prochainIdp = () => `BEN-${String(++numBeneficiaire).padStart(6, '0')}`;

  await etape(prisma, 'Seed métier : agents et familles', async (tx) => {
    for (let i = 0; i < 40; i++) {
      const matricule = 100001 + i;
      const statutPEC = i < 4 ? StatutPEC.DIRECTEUR : i < 8 ? StatutPEC.CHEF_AGENCE : i < 14 ? StatutPEC.CHEF_SERVICE : StatutPEC.AGENT;
      const enAgence = i >= 4 && i < 8 ? true : i >= 14 && aleatoire() < 0.3;
      const service = choisir(services);
      const structure = i < 4 ? DIRECTIONS[i].code : enAgence ? choisir(AGENCES)[0] : service.direction;
      const retraite = i >= 34;

      const idAgent = await personneParIdp(tx, prochainIdp(), personneAleatoire(retraite ? 61 : 25, retraite ? 70 : 59));
      await tx.agent.upsert({
        where: { matricule },
        update: {},
        create: {
          id: idAgent,
          matricule,
          carteProfessionnellePath: `seed/cartes-pro/${matricule}.pdf`,
          dateEntree: date(entier(1995, 2024), entier(1, 12), entier(1, 28)),
          statutPEC,
          agentType: retraite ? AgentType.AGENT_RETRAITE : AgentType.AGENT_ACTIF,
          structureID: structure,
          serviceID: enAgence || i < 4 ? null : service.code,
          fonction: i < 4 ? 'Directeur' : i < 8 ? 'Chef d’agence' : i < 14 ? 'Chef de service' : choisir(FONCTIONS),
          categorieID: choisir(CATEGORIES_AGENT),
        },
      });

      // Conjoint (~55 %) et 0 à 3 enfants.
      const agentPersonne = await tx.personne.findUniqueOrThrow({ where: { id: idAgent } });
      if (aleatoire() < 0.55) {
        const sexe = agentPersonne.sexe === Sexe.MASCULIN ? Sexe.FEMININ : Sexe.MASCULIN;
        const p = { ...personneAleatoire(25, 65, sexe), nom: agentPersonne.nom };
        const id = await personneParIdp(tx, prochainIdp(), p);
        await tx.familleAgent.upsert({
          where: { id }, update: {},
          create: { id, agentMatricule: matricule, carteSocialePath: `seed/cartes-sociales/${id}.pdf` },
        });
        await tx.conjoint.upsert({ where: { id }, update: {}, create: { id } });
      }
      const naissanceAgent = agentPersonne.dateNaissance.getUTCFullYear();
      for (let e = 0, n = entier(0, 3); e < n; e++) {
        const annee = Math.min(2025, naissanceAgent + entier(22, 40));
        const p = { ...personneAleatoire(0, 0), nom: agentPersonne.nom, dateNaissance: date(annee, entier(1, 12), entier(1, 28)) };
        const id = await personneParIdp(tx, prochainIdp(), p);
        await tx.familleAgent.upsert({
          where: { id }, update: {},
          create: { id, agentMatricule: matricule, carteSocialePath: `seed/cartes-sociales/${id}.pdf` },
        });
        await tx.enfant.upsert({ where: { id }, update: {}, create: { id } });
      }
    }
  });
}

async function seedPrestataires(prisma: PrismaClient): Promise<number[]> {
  return etape(prisma, 'Seed métier : prestataires', async (tx) => {
    const lieux: number[] = [];
    for (const nom of LIEUX) {
      const l = (await tx.lieu.findFirst({ where: { nom } })) ?? (await tx.lieu.create({ data: { nom } }));
      lieux.push(l.id);
    }
    const categories: number[] = [];
    for (const nom of CATEGORIES_PRESTATAIRE) {
      const c = (await tx.categoriePrestataire.findFirst({ where: { nom } })) ?? (await tx.categoriePrestataire.create({ data: { nom } }));
      categories.push(c.id);
    }

    const ids: number[] = [];
    for (let i = 0; i < 15; i++) {
      const c = i % CATEGORIES_PRESTATAIRE.length;
      const l = i % LIEUX.length;
      const nom = `${CATEGORIES_PRESTATAIRE[c]} ${choisir(['Saint-Joseph', 'Espoir', 'Fitiavana', 'Avenir', 'Soa', 'Centrale', 'du Lac'])} ${LIEUX[l]} ${i + 1}`;
      // Conventions : 2 expirées, 2 qui expirent sous 30 jours, le reste en cours.
      const fin = i < 2 ? ilYa(entier(30, 200)) : i < 4 ? ilYa(-entier(5, 30)) : ilYa(-entier(120, 700));
      const debut = new Date(fin.getTime() - 3 * 365 * 86_400_000);
      const existant = await tx.prestataire.findFirst({ where: { nif: `NIF-${4000000 + i}` } });
      const p = existant ?? (await tx.prestataire.create({
        data: {
          nom,
          adresse: `Lot ${entier(1, 99)} ${choisir(['Rue', 'Avenue', 'Boulevard'])} ${choisir(NOMS)}, ${LIEUX[l]}`,
          statut: aleatoire() < 0.4 ? StatutPrestataire.PUBLIC : StatutPrestataire.PRIVE,
          nif: `NIF-${4000000 + i}`,
          stat: `STAT-${86100 + i}-${2010 + (i % 15)}`,
          dateDebutConvention: debut,
          dateFinConvention: fin,
          listePrestation: [NATURES[i % NATURES.length], NATURES[(i + 2) % NATURES.length]].join(', '),
          echeanceRenouvellement: '3 mois avant échéance',
          echeanceResiliation: '1 mois de préavis',
          observation: i < 2 ? 'Convention expirée, renouvellement en cours.' : null,
          conventionPath: `seed/conventions/prestataire-${i + 1}.pdf`,
          lieuID: lieux[l],
          categorieID: categories[c],
        },
      }));
      ids.push(p.id);
    }
    return ids;
  });
}

async function seedAttestations(prisma: PrismaClient, prestataires: number[]): Promise<void> {
  await etape(prisma, 'Seed métier : attestations', async (tx) => {
    if ((await tx.attestation.count()) > 0) return; // déjà seedées
    const idps = (await tx.beneficiaire.findMany({ select: { idp: true } })).map(({ idp }) => idp);
    for (let i = 0; i < 80; i++) {
      const r = aleatoire();
      const statut = r < 0.6 ? StatutAttestation.VALIDEE : r < 0.85 ? StatutAttestation.EN_ATTENTE : StatutAttestation.REFUSEE;
      const datePEC = ilYa(entier(0, 180));
      await tx.attestation.create({
        data: {
          naturePrestation: choisir(NATURES),
          servicePrestataire: choisir(['Urgences', 'Médecine générale', 'Pédiatrie', 'Maternité', null]),
          statut,
          datePEC,
          dateValidation: statut === StatutAttestation.EN_ATTENTE ? null : new Date(datePEC.getTime() + entier(0, 3) * 86_400_000),
          attestationPath: statut === StatutAttestation.VALIDEE ? `seed/attestations/${i + 1}.pdf` : null,
          prestataireID: choisir(prestataires),
          idpBeneficiaire: choisir(idps),
        },
      });
    }
  });
}

/** Quelques lignes en cours de suppression, pour l'écran des demandes. */
async function seedCasSuppression(prisma: PrismaClient): Promise<void> {
  await etape(prisma, 'Seed métier : cas de suppression', async (tx) => {
    await tx.lieu.updateMany({ where: { nom: 'Antsirabe' }, data: { suppressionStatut: SuppressionStatut.EN_ATTENTE, causeSuppression: 'Doublon avec un autre lieu.' } });
    await tx.agent.updateMany({ where: { matricule: 100039 }, data: { suppressionStatut: SuppressionStatut.EN_ATTENTE, causeSuppression: 'Agent décédé.' } });
    const a = await tx.attestation.findFirst({ where: { statut: StatutAttestation.REFUSEE }, orderBy: { id: 'asc' } });
    if (a) await tx.attestation.update({ where: { id: a.id }, data: { suppressionStatut: SuppressionStatut.REJETE, causeSuppression: 'Saisie en double.' } });
  });
}

async function main(): Promise<void> {
  const url =
    process.env.DATABASE_URL ??
    `postgresql://${encodeURIComponent(process.env.DB_USER ?? '')}:${encodeURIComponent(process.env.DB_PASSWORD ?? '')}` +
      `@${process.env.DB_HOST}:${process.env.DB_PORT}/${process.env.DB_NAME}`;
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
  try {
    if (process.argv.includes('--reset')) await reinitialiser(prisma);
    await seedOrganisation(prisma);
    await seedAgentsEtFamilles(prisma);
    const prestataires = await seedPrestataires(prisma);
    await seedAttestations(prisma, prestataires);
    await seedCasSuppression(prisma);

    const comptes = {
      structures: await prisma.structureOrganisationnelle.count(),
      directions: await prisma.direction.count(),
      services: await prisma.service.count(),
      agences: await prisma.agence.count(),
      categoriesAgents: await prisma.categorieAgent.count(),
      personnes: await prisma.personne.count(),
      agents: await prisma.agent.count(),
      famille: await prisma.familleAgent.count(),
      conjoints: await prisma.conjoint.count(),
      enfants: await prisma.enfant.count(),
      beneficiaires: await prisma.beneficiaire.count(),
      lieux: await prisma.lieu.count(),
      categoriesPrestataire: await prisma.categoriePrestataire.count(),
      prestataires: await prisma.prestataire.count(),
      attestations: await prisma.attestation.count(),
    };
    console.table(comptes);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((erreur: unknown) => {
  console.error(erreur);
  process.exitCode = 1;
});
