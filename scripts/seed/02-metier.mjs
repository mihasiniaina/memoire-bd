/**
 * Seed des entités métier avec fichiers (catégories B et C), via l'API.
 *
 * Passer par l'API garantit que les cartes et conventions sont écrites sur le
 * disque par FileStorageService, que les bénéficiaires et leurs IDP sont créés
 * par l'application et que les PDF d'attestation sont générés.
 *
 * Prérequis :
 *   - l'API tourne (SEED_API, par défaut http://localhost:3000) ;
 *   - les référentiels sont seedés (01-referentiels.sql) ;
 *   - SEED_COOKIE contient la valeur du cookie `cem_session` d'une session
 *     connectée avec les droits agents, familles, prestataires et attestations.
 *
 * Rejouable : un agent (matricule) ou un prestataire (NIF) déjà présent est
 * sauté avec sa famille ; les attestations ne sont créées que s'il n'y en a aucune.
 *
 * Usage : SEED_COOKIE=... node scripts/seed/02-metier.mjs
 */
import { carte, pdf } from './fixtures.mjs';

// Dans un navigateur ouvert sur l'API, la session du navigateur suffit.
const NAVIGATEUR = typeof window !== 'undefined';
const ENV = NAVIGATEUR ? {} : process.env;
const API = (ENV.SEED_API ?? (NAVIGATEUR ? window.location.origin : 'http://localhost:3000')).replace(/\/+$/, '');
const COOKIE = ENV.SEED_COOKIE?.trim();
if (!NAVIGATEUR && !COOKIE) {
  console.error('SEED_COOKIE manquant : valeur du cookie cem_session de ta session.');
  process.exit(1);
}

// ---------------------------------------------------------------------------
// Aléatoire déterministe
// ---------------------------------------------------------------------------
let graine = 20261221;
function aleatoire() {
  graine = (graine + 0x6d2b79f5) | 0;
  let t = graine;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const entier = (min, max) => min + Math.floor(aleatoire() * (max - min + 1));
const choisir = (liste) => liste[entier(0, liste.length - 1)];
const jour = (a, m, j) => new Date(Date.UTC(a, m - 1, j)).toISOString();
const ilYa = (jours) => new Date(Date.now() - jours * 86_400_000).toISOString();

// ---------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------
let csrf;
async function appel(methode, chemin, corps) {
  const enTetes = COOKIE ? { cookie: `cem_session=${COOKIE}` } : {};
  if (methode !== 'GET') enTetes['x-csrf-token'] = csrf;
  let body;
  if (corps instanceof FormData) body = corps;
  else if (corps) {
    body = JSON.stringify(corps);
    enTetes['content-type'] = 'application/json';
  }
  const reponse = await fetch(`${API}${chemin}`, { method: methode, headers: enTetes, body, credentials: 'same-origin' });
  const texte = await reponse.text();
  const donnees = texte ? (() => { try { return JSON.parse(texte); } catch { return texte; } })() : null;
  return { statut: reponse.status, donnees };
}
async function ok(methode, chemin, corps) {
  const r = await appel(methode, chemin, corps);
  if (r.statut >= 400) {
    throw new Error(`${methode} ${chemin} → ${r.statut} ${JSON.stringify(r.donnees)}`);
  }
  return r.donnees;
}
function formulaire(champs, nomFichier, fichier, type, nom) {
  const f = new FormData();
  for (const [cle, valeur] of Object.entries(champs)) {
    if (valeur !== null && valeur !== undefined) f.append(cle, String(valeur));
  }
  f.append(nomFichier, new Blob([fichier], { type }), nom);
  return f;
}

// ---------------------------------------------------------------------------
// Données
// ---------------------------------------------------------------------------
const NOMS = ['RAKOTO', 'RABE', 'RASOA', 'RANDRIA', 'RAZAFY', 'RAKOTOMALALA', 'RAHARIMANANA',
  'RAMAROSON', 'RANDRIANASOLO', 'RAZAFINDRAKOTO', 'RAVELOJAONA', 'RASOLOFO', 'ANDRIAMAHEFA',
  'RAJAONARIVELO', 'RAKOTONIRINA', 'RANDRIAMAMPIANINA'];
const PRENOMS = {
  MASCULIN: ['Hery', 'Tiana', 'Mamy', 'Haja', 'Toky', 'Fidy', 'Njaka', 'Rivo', 'Andry', 'Solofo', 'Tahina', 'Fano'],
  FEMININ: ['Voahangy', 'Lalao', 'Hanta', 'Mialy', 'Fara', 'Nirina', 'Onja', 'Volana', 'Tsiry', 'Hasina', 'Soa', 'Bodo'],
};
const DIRECTIONS = {
  DG: ['DG-SEC', 'DG-AUD'], DRH: ['DRH-PAIE', 'DRH-SOC', 'DRH-FORM'],
  DSI: ['DSI-DEV', 'DSI-INF'], DAF: ['DAF-CPT', 'DAF-ACH', 'DAF-TRE'],
};
const AGENCES = ['AG-TNR', 'AG-TMM', 'AG-MJN', 'AG-FIA', 'AG-TLE', 'AG-DIE', 'AG-ABE', 'AG-MOR'];
const CATEGORIES = ['I', 'II', 'III', 'IV', 'HC', 'CADRE'];
const FONCTIONS = ['Assistant', 'Comptable', 'Développeur', 'Gestionnaire', 'Technicien', 'Chargé d’études', 'Secrétaire'];
const NATURES = ['Consultation', 'Hospitalisation', 'Analyses biologiques', 'Radiologie', 'Soins dentaires', 'Médicaments', 'Chirurgie'];
const NB_AGENTS = 40;
const NB_PRESTATAIRES = 15;

const sexeAleatoire = () => (aleatoire() < 0.5 ? 'MASCULIN' : 'FEMININ');
const naissance = (ageMin, ageMax) => jour(2026 - entier(ageMin, ageMax), entier(1, 12), entier(1, 28));

/** Profil d'un agent i (0..39) : 4 directeurs, 4 chefs d'agence, 6 chefs de service, 6 retraités. */
function profilAgent(i) {
  const direction = Object.keys(DIRECTIONS)[i % 4];
  const retraite = i >= NB_AGENTS - 6;
  const agence = !retraite && ((i >= 4 && i < 8) || (i >= 14 && aleatoire() < 0.3));
  const base = {
    statutPEC: i < 4 ? 'DIRECTEUR' : i < 8 ? 'CHEF_AGENCE' : i < 14 ? 'CHEF_SERVICE' : 'AGENT',
    fonction: i < 4 ? 'Directeur' : i < 8 ? 'Chef d’agence' : i < 14 ? 'Chef de service' : choisir(FONCTIONS),
    categorieID: choisir(CATEGORIES),
  };
  if (retraite) return { ...base, statutPEC: 'AGENT', backOfficeFrontOffice: 'RETRAITE', ageMin: 61, ageMax: 72 };
  if (agence) return { ...base, backOfficeFrontOffice: 'AGENCE', structureID: i < 8 ? AGENCES[i - 4] : choisir(AGENCES), ageMin: 25, ageMax: 59 };
  return {
    ...base,
    backOfficeFrontOffice: 'DIRECTION',
    structureID: direction,
    codeService: i < 4 ? null : choisir(DIRECTIONS[direction]),
    ageMin: 25, ageMax: 59,
  };
}

// ---------------------------------------------------------------------------
// Étapes
// ---------------------------------------------------------------------------
async function seedAgentsEtFamilles() {
  const crees = [];
  let familles = 0;
  for (let i = 0; i < NB_AGENTS; i++) {
    const matricule = 100001 + i;
    const { ageMin, ageMax, ...profil } = profilAgent(i);
    const sexe = sexeAleatoire();
    const nom = choisir(NOMS);
    const nbEnfants = entier(0, 3);
    const avecConjoint = aleatoire() < 0.55;

    if ((await appel('GET', `/agents/${matricule}`)).statut === 200) continue;

    const dateNaissance = naissance(ageMin, ageMax);
    await ok('POST', '/agents', formulaire(
      {
        matricule, nom, prenom: choisir(PRENOMS[sexe]), sexe, dateNaissance,
        dateEntree: jour(entier(1995, 2024), entier(1, 12), entier(1, 28)),
        ...profil,
      },
      'image', await carte(matricule), 'image/png', `carte-pro-${matricule}.png`,
    ));
    crees.push(matricule);

    if (avecConjoint) {
      const sexeConjoint = sexe === 'MASCULIN' ? 'FEMININ' : 'MASCULIN';
      await ok('POST', '/agent-families/spouses', formulaire(
        { agentMatricule: matricule, nom, prenom: choisir(PRENOMS[sexeConjoint]), sexe: sexeConjoint, dateNaissance: naissance(ageMin, ageMax) },
        'image', await carte(matricule * 7, [40, 120, 90]), 'image/png', `carte-sociale-${matricule}-c.png`,
      ));
      familles++;
    }
    const anneeAgent = Number(dateNaissance.slice(0, 4));
    for (let e = 0; e < nbEnfants; e++) {
      const s = sexeAleatoire();
      await ok('POST', '/agent-families/children', formulaire(
        { agentMatricule: matricule, nom, prenom: choisir(PRENOMS[s]), sexe: s, dateNaissance: jour(Math.min(2025, anneeAgent + entier(22, 40)), entier(1, 12), entier(1, 28)) },
        'image', await carte(matricule * 11 + e, [40, 120, 90]), 'image/png', `carte-sociale-${matricule}-e${e + 1}.png`,
      ));
      familles++;
    }
    if (!NAVIGATEUR) process.stdout.write(`\ragents créés : ${crees.length}`);
  }
  console.log(`\nAgents créés : ${crees.length}, membres de famille : ${familles}`);
  return crees;
}

async function seedPrestataires() {
  const lieux = await ok('GET', '/locations');
  const categories = await ok('GET', '/provider-categories');
  const existants = new Map((await ok('GET', '/providers')).map((p) => [p.nif, p.id]));
  const ids = [];
  for (let i = 0; i < NB_PRESTATAIRES; i++) {
    const nif = `NIF-${4000000 + i}`;
    const categorie = categories[i % categories.length];
    const lieu = lieux[i % lieux.length];
    const suffixe = choisir(['Saint-Joseph', 'Espoir', 'Fitiavana', 'Avenir', 'Soa', 'Centrale', 'du Lac']);
    if (existants.has(nif)) { ids.push(existants.get(nif)); continue; }

    // 2 conventions expirées, 2 qui expirent sous 30 jours, le reste en cours.
    const finJours = i < 2 ? entier(30, 200) : i < 4 ? -entier(5, 30) : -entier(120, 700);
    const fin = ilYa(finJours);
    const debut = ilYa(finJours + 3 * 365);
    const nom = `${categorie.nom} ${suffixe} ${lieu.nom}`;
    const prestations = [NATURES[i % NATURES.length], NATURES[(i + 2) % NATURES.length]].join(', ');
    const cree = await ok('POST', '/providers', formulaire(
      {
        nom,
        adresse: `Lot ${entier(1, 99)} ${choisir(['Rue', 'Avenue', 'Boulevard'])} ${choisir(NOMS)}, ${lieu.nom}`,
        statut: aleatoire() < 0.4 ? 'PUBLIC' : 'PRIVE',
        nif,
        stat: `STAT-${86100 + i}-${2010 + (i % 15)}`,
        dateDebutConvention: debut,
        dateFinConvention: fin,
        listePrestation: prestations,
        echeanceRenouvellement: '3 mois avant échéance',
        echeanceResiliation: '1 mois de préavis',
        observation: i < 2 ? 'Convention expirée, renouvellement en cours.' : null,
        lieuID: lieu.id,
        categorieID: categorie.id,
      },
      'convention',
      pdf([`Convention de prise en charge - ${nom}`, `NIF : ${nif}`, `Du ${debut.slice(0, 10)} au ${fin.slice(0, 10)}`, `Prestations : ${prestations}`, 'Document fictif genere pour le seed.']),
      'application/pdf', `convention-${nif}.pdf`,
    ));
    ids.push(cree.id);
  }
  console.log(`Prestataires : ${ids.length} (dont ${ids.length - existants.size} créés)`);
  return ids;
}

async function seedAttestations(prestataires) {
  // Rejouable : l'étape ne s'exécute que si la base n'a encore aucune attestation.
  if ((await ok('GET', '/attestations')).length > 0) return console.log('Attestations : déjà présentes, étape sautée.');
  const matricules = Array.from({ length: NB_AGENTS }, (_, i) => 100001 + i);
  const idps = [];
  for (const m of matricules) {
    for (const b of await ok('GET', `/beneficiaries/by-matricule/${m}`)) idps.push(b.idp);
  }
  // POST /attestations ne renvoie pas d'id : on repère les nouvelles par différence.
  const avant = new Set((await ok('GET', '/attestations')).map((a) => a.id));
  for (let i = 0; i < 80; i++) {
    await ok('POST', '/attestations', {
      naturePrestation: choisir(NATURES),
      servicePrestataire: choisir(['Urgences', 'Médecine générale', 'Pédiatrie', 'Maternité', null]),
      providerID: choisir(prestataires),
      idpBeneficiaire: choisir(idps),
      datePEC: ilYa(entier(0, 180)),
    });
  }
  const nouvelles = (await ok('GET', '/attestations')).filter((a) => !avant.has(a.id));
  const bilan = { VALIDEE: 0, REFUSEE: 0, EN_ATTENTE: 0 };
  for (const a of nouvelles) {
    const r = aleatoire();
    if (r < 0.6) { await ok('PATCH', `/attestations/${a.id}/approval`); bilan.VALIDEE++; }
    else if (r < 0.75) { await ok('PATCH', `/attestations/${a.id}/rejection`); bilan.REFUSEE++; }
    else bilan.EN_ATTENTE++;
  }
  console.log('Attestations :', bilan);
}

export async function main() {
  const r = await appel('GET', '/auth/csrf');
  if (r.statut !== 200) throw new Error(`Session refusée (${r.statut}) : vérifie SEED_COOKIE.`);
  csrf = r.donnees.csrfToken;

  await seedAgentsEtFamilles();
  const prestataires = await seedPrestataires();
  await seedAttestations(prestataires);
}

if (!NAVIGATEUR) {
  main().catch((e) => {
    console.error(`\n${e.message}`);
    process.exitCode = 1;
  });
}
