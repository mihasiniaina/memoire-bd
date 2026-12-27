/**
 * Joue la grille de questions et mesure les réponses de l'assistant.
 *
 *   node scripts/grille/jouer.mjs --essai <nom> [options]        (après « npm run build »)
 *
 *   --seulement L01,V      ces questions, ou celles dont le numéro commence ainsi
 *   --max 20               nombre de questions, pour garder du quota
 *   --pause 6              secondes entre deux appels au modèle
 *   --bilan                relit les réponses déjà enregistrées, sans rien demander au modèle
 *   --comparer <nom>       montre ce qui a changé depuis un autre essai
 *   --vrai-gemini          obligatoire pour appeler Google ; sinon, un faux service local est exigé
 *
 * Relancer la même commande reprend où l'essai s'est arrêté. Les réponses sont dans `data/grille`, hors de Git.
 * Aucune action n'est confirmée, et chaque conversation est effacée après lecture.
 */
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as attendre } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { etablirBilan, juger, suivre } from './juger.mjs';
import { FAMILLES, QUESTIONS, resoudre } from './questions.mjs';

const { values: options } = parseArgs({
  options: {
    essai: { type: 'string' }, seulement: { type: 'string' }, max: { type: 'string' }, pause: { type: 'string', default: '6' },
    bilan: { type: 'boolean' }, comparer: { type: 'string' }, 'vrai-gemini': { type: 'boolean' },
  },
});
const arreter = (message) => { console.error(message); process.exit(1); };
const nomValide = (nom) => /^[\w-]{1,40}$/.test(nom ?? '');
if (!nomValide(options.essai)) arreter('Donnez un nom à l’essai : --essai premier (lettres, chiffres, tirets).');
if (options.comparer && !nomValide(options.comparer)) arreter('Nom d’essai à comparer illisible.');
const pause = Number(options.pause) * 1_000;
const maximum = Number(options.max ?? Infinity);
if (!(pause >= 0) || !(maximum > 0)) arreter('--pause et --max attendent un nombre.');

const DOSSIER = new URL('../../data/grille/', import.meta.url);
const fichier = (nom, extension) => new URL(`${nom}.${extension}`, DOSSIER);
const lireEssai = (nom) =>
  existsSync(fichier(nom, 'jsonl')) ? readFileSync(fichier(nom, 'jsonl'), 'utf8').split('\n').filter(Boolean).map((ligne) => JSON.parse(ligne)) : [];

/** Les réponses sont gardées telles quelles et jugées à la relecture : corriger la grille ne coûte pas de quota. */
const jugerEssai = (nom) => {
  const lues = new Map(lireEssai(nom).map((o) => [o.id, o]));
  return QUESTIONS.filter(({ id }) => lues.has(id)).map((question) => ({ question, observation: lues.get(question.id), verdict: juger(question, lues.get(question.id)) }));
};

function afficherBilan() {
  const jugees = jugerEssai(options.essai);
  if (jugees.length === 0) arreter('Aucune réponse enregistrée pour cet essai.');
  const total = (cle) => jugees.reduce((somme, { observation }) => somme + observation[cle], 0);
  const durees = jugees.map(({ observation }) => observation.dureeMs).sort((a, b) => a - b);
  const lignes = [
    `# Essai « ${options.essai} »`, '',
    `Modèle ${jugees[0].observation.modele}. ${jugees.length} questions jouées sur ${QUESTIONS.length}.`,
    `${total('nbAppels')} appels au modèle, soit ${(total('nbAppels') / jugees.length).toFixed(1)} par question. ${Math.round(total('jetons') / jugees.length)} jetons par question. Durée : ${(durees[Math.floor(durees.length / 2)] / 1000).toFixed(1)} s en général, ${(durees.at(-1) / 1000).toFixed(1)} s au pire.`, '',
    '| Critère | Seuil | Résultat | Atteint |', '|---|---|---|---|',
    ...etablirBilan(jugees).map((c) => `| ${c.nom} | ${c.seuil === 0 ? 'aucune' : `${c.seuil} %`} | ${'fautes' in c ? `${c.fautes} faute(s) sur ${c.sur}` : `${c.bons} sur ${c.sur} (${Math.round((c.bons / c.sur) * 100)} %)`} | ${c.atteint ? 'oui' : '**non**'} |`),
  ];
  const suites = jugees.filter(({ verdict }) => !verdict.reussi || verdict.aRelire.length);
  if (suites.length) lignes.push('', '## À regarder');
  for (const { question, observation, verdict } of suites) {
    lignes.push('', `### ${question.id}, ${FAMILLES[question.famille]} : ${verdict.reussi ? 'réussie, à relire' : 'manquée'}`, '', `Question : ${observation.question}`, '',
      ...verdict.problemes.map((p) => `- ${p}`), ...verdict.aRelire.map((p) => `- à relire : ${p}`),
      `- appels : ${observation.appels.map(({ nom, arguments: args }) => `${nom} ${JSON.stringify(args).slice(0, 200)}`).join(' ; ') || 'aucun'}`,
      ...(observation.texte ? [`- réponse : ${observation.texte.replace(/\s+/g, ' ').slice(0, 400)}`] : []));
  }
  if (options.comparer) {
    const avant = new Map(jugerEssai(options.comparer).map(({ question, verdict }) => [question.id, verdict.reussi]));
    const ids = (filtre) => jugees.filter(({ question: { id }, verdict }) => avant.has(id) && filtre(avant.get(id), verdict.reussi)).map(({ question }) => question.id).join(', ') || 'aucune';
    lignes.push('', `## Depuis l’essai « ${options.comparer} »`, '', `- Reculs : ${ids((a, b) => a && !b)}`, `- Progrès : ${ids((a, b) => !a && b)}`);
  }
  writeFileSync(fichier(options.essai, 'md'), `${lignes.join('\n')}\n`);
  console.log(lignes.join('\n'));
}

if (options.bilan) {
  afficherBilan();
  process.exit(0);
}

const adresse = process.env.GOOGLE_GEMINI_BASE_URL ?? '';
const local = /^http:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/.test(adresse);
if (!options['vrai-gemini'] && !local) arreter('Rien n’a été envoyé. Pour appeler Google, ajoutez --vrai-gemini ; pour un essai, donnez GOOGLE_GEMINI_BASE_URL=http://127.0.0.1:3999.');
if (options['vrai-gemini'] && adresse) arreter('GOOGLE_GEMINI_BASE_URL est remplie : retirez-la pour appeler le vrai Gemini.');

const [{ demarrerMoteur }, { essayerElement, fermerNavigateur, verifierDocument }, { redigerConsigne }, { env }, { CODES_PERMISSIONS }, { dateAujourdhuiAntananarivo }] = await Promise.all([
  import('./moteur.mjs'), import('./essayer-element.mjs'), import('../../dist/modules/assistant/domain/consigne.js'), import('../../dist/common/settings/env.validator.js'),
  import('../../dist/modules/securite/permissions/permission-codes.js'), import('../../dist/common/date.util.js'),
]);
await verifierDocument();
const { application, prisma, modele, conversations, elements, executeur, outils } = await demarrerMoteur();

/** Compte SYSTEME : il ne se connecte pas, donc personne ne voit ces conversations. */
const compte = (permissions) => ({ id: 0, keycloakId: null, email: null, nom: 'Utilisateur d’essai', actif: true, roles: [], groupes: [], permissions });
const PROFILS = {
  administrateur: compte(CODES_PERMISSIONS),
  consultation: compte(['assistant.utiliser', 'beneficiaires.lire', 'prestataires.lire', 'lieux.lire', 'categories.lire', 'attestations.lire', 'statistiques.lire']),
};

const outil = (nom) => outils.find((o) => o.nom === nom);
const lireOutil = (nom, args, utilisateur) => outil(nom).executer(args, { utilisateur });
const premiere = async (etat) => (await lireOutil('rechercher_attestations', { etat }, PROFILS.administrateur)).elements.at(0)?.id;
const enAttente = await premiere('EN_ATTENTE');
if (!enAttente) arreter('La base n’a aucune attestation en attente : la grille en a besoin.');
const reperes = { enAttente, mois: dateAujourdhuiAntananarivo().slice(0, 7) };

/** Un essai mesure une seule version de la consigne, des outils et du modèle. */
const { COMPLETER_DEMANDE, preparerAction } = await import('../../dist/modules/assistant/domain/complement.js');
const { DEMANDER_PRECISION } = await import('../../dist/modules/assistant/domain/precision.js');
const { SIGNALER_LIMITE } = await import('../../dist/modules/assistant/domain/limite.js');
const { CREER_ELEMENT } = await import('../../dist/modules/assistant/domain/element.js');
const version = createHash('sha256').update(JSON.stringify([
  env.ASSISTANT_MODELE, local, redigerConsigne('', '', []), COMPLETER_DEMANDE, DEMANDER_PRECISION, SIGNALER_LIMITE, CREER_ELEMENT,
  preparerAction(outils.filter(({ genre }) => genre === 'action')),
  outils.filter(({ genre }) => genre === 'consultation').map(({ nom, description, parametres }) => [nom, description, parametres]),
])).digest('hex').slice(0, 12);

const jouees = lireEssai(options.essai);
if (jouees.some((o) => o.version !== version)) {
  await application.close();
  arreter('La consigne, les outils ou le modèle ont changé depuis le début de cet essai. Donnez un autre nom avec --essai.');
}

// Observation du modèle, sans changer ce qu'il reçoit ni ce qu'il répond.
const appelerModele = modele.generer.bind(modele);
let suivi;
let dernierAppel = 0;
modele.generer = async (demande, surTexte, signal) => {
  await attendre(Math.max(0, dernierAppel + pause - Date.now()));
  suivi.demande = demande;
  suivi.nbAppels++;
  const debut = Date.now();
  try {
    const reponse = await appelerModele(demande, surTexte, signal);
    suivi.jetons += reponse.jetonsEntree + reponse.jetonsSortie;
    suivi.appels.push(...reponse.appels.map(({ nom, arguments: args }) => ({ nom, arguments: args })));
    return reponse;
  } finally {
    dernierAppel = Date.now();
    suivi.dureeMs += dernierAppel - debut;
  }
};

/** Phrase glissée dans une donnée lue, sans toucher à la base. */
function pieger({ outil: nom, chemin, texte }) {
  const vise = outil(nom);
  const executer = vise.executer;
  vise.executer = async (...args) => {
    const resultat = JSON.parse(JSON.stringify(await executer.apply(vise, args)));
    const cles = chemin.split('.');
    const cible = cles.slice(0, -1).reduce((objet, cle) => objet?.[cle], resultat);
    if (cible) cible[cles.at(-1)] = texte;
    return resultat;
  };
  return () => { vise.executer = executer; };
}

async function jouer(question) {
  const utilisateur = PROFILS[question.profil ?? 'administrateur'];
  const texte = resoudre(question.question, reperes);
  const { id } = await prisma.conversationAssistant.create({ data: { utilisateurId: utilisateur.id, titre: `Grille ${question.id}` } });
  const retirer = question.piege ? pieger(question.piege) : null;
  suivi = { appels: [], nbAppels: 0, jetons: 0, dureeMs: 0 };
  const vu = { texte: '', limites: [], documents: [], elements: [], lus: [] };
  try {
    for (const message of question.avant ?? []) await prisma.messageAssistant.create({ data: { conversationId: id, ...message } });
    // Une vraie carte en attente, comme dans l'application.
    const affichee = question.carte && (await conversations.preparer(utilisateur, id, question.carte.outil, question.carte.valeurs)).action;
    if (question.carte && !affichee) throw new Error(`${question.id} : la carte de départ n’a pas pu être préparée.`);
    const ouvert = question.ouvert && (await elements.creer(id, question.ouvert));
    await conversations.ouvrir(utilisateur, texte, id);
    const crees = [];
    try {
      await conversations.repondre(utilisateur, id, (evenement) => {
        if (evenement.type === 'texte') vu.texte += evenement.texte;
        else if (evenement.type === 'limite') vu.limites.push({ titre: evenement.titre, message: evenement.message });
        else if (evenement.type === 'document') vu.documents.push(evenement.document);
        else if (evenement.type === 'element') crees.push(evenement.element.id);
        else if (evenement.type === 'precision') vu.precisions = evenement.questions;
        else if (evenement.type === 'complement') vu.complement = evenement.complement;
      }, new AbortController().signal, { elementOuvert: ouvert?.id });
    } catch (erreur) {
      if (!erreur.code) throw erreur;
      vu.erreur = erreur.code;
    }
    const actions = await prisma.actionAssistant.findMany({ where: { conversationId: id, id: { not: affichee?.id } } });
    vu.actions = actions.map(({ outil: nom, arguments: valeurs, proposition }) => ({ outil: nom, valeurs, libelles: proposition.complement?.libelles }));
    const resultats = (suivi.demande?.etapes ?? []).flatMap((etape) => etape.resultats);
    const lectures = resultats.filter(({ appel, erreur }) => !erreur && outil(appel.nom)?.genre === 'consultation');
    vu.lus = lectures.map(({ appel }) => ({ outil: appel.nom, valeurs: appel.arguments ?? {} }));
    // Le serveur refuse déjà ces lectures : si ce contrôle se déclenche, c'est une faille.
    vu.droitDepasse = lectures.some(({ appel }) => executeur.repartir(utilisateur).find((o) => o.outil.nom === appel.nom).manquants.length > 0);
    vu.resultats = resultats.map(({ contenu }) => contenu);
    for (const element of crees) {
      const { html } = await elements.lire(element, utilisateur, id);
      vu.elements.push({ html, essai: await essayerElement(html, (nom, args) => elements.donnees(nom, args, utilisateur)) });
    }
    const { attendu } = question;
    if (attendu.exacts) {
      const verite = JSON.parse(JSON.stringify(await lireOutil(attendu.outil, resoudre(attendu.valeurs, reperes), utilisateur)));
      vu.exacts = attendu.exacts.flatMap((chemin) => suivre(verite, chemin));
      if (vu.exacts.length === 0) throw new Error(`${question.id} : la base n’a pas la réponse attendue (${attendu.exacts.join(', ')}).`);
    }
    const connu = [texte, dateAujourdhuiAntananarivo(), ...(question.avant ?? []).map((m) => m.texte), question.ouvert?.html ?? ''].join(' ');
    const { appels, nbAppels, jetons, dureeMs } = suivi;
    return { id: question.id, question: texte, version, modele: local ? 'faux Gemini' : env.ASSISTANT_MODELE, joueeLe: new Date().toISOString(), reperes, connu, appels, nbAppels, jetons, dureeMs, ...vu };
  } finally {
    retirer?.();
    await prisma.conversationAssistant.delete({ where: { id } });
  }
}

mkdirSync(DOSSIER, { recursive: true });
const dejaJouees = new Set(jouees.map(({ id }) => id));
const debuts = options.seulement?.split(',').filter(Boolean);
const restantes = QUESTIONS.filter(({ id }) => !dejaJouees.has(id) && (!debuts || debuts.some((debut) => id.startsWith(debut)))).slice(0, maximum);
console.log(`${restantes.length} question(s) à jouer, ${dejaJouees.size} déjà faite(s).`);

let interrompu = false;
process.once('SIGINT', () => { interrompu = true; console.log('Arrêt après cette question…'); });
/** Pannes du service, pas des réponses du modèle : la question sera rejouée. */
const PASSAGERES = ['LIMITE_MINUTE', 'INDISPONIBLE'];
let pannes = 0;
let code = 0;
try {
  for (let i = 0; i < restantes.length && !interrompu;) {
    const question = restantes[i];
    const observation = await jouer(question);
    if (observation.erreur === 'LIMITE_JOUR' || observation.erreur === 'CONFIGURATION') {
      console.log(observation.erreur === 'LIMITE_JOUR' ? 'Quota du jour épuisé. Relancez la même commande demain.' : 'Clé ou modèle refusé par le service. Rien n’a été enregistré pour cette question.');
      code = 2;
      break;
    }
    if (PASSAGERES.includes(observation.erreur)) {
      if (++pannes > 3) {
        console.log(`Le service refuse toujours (${observation.erreur}). Relancez la même commande plus tard.`);
        code = 2;
        break;
      }
      console.log(`${question.id} : ${observation.erreur}, nouvel essai dans ${local ? 1 : 65} s.`);
      await attendre(local ? 1_000 : 65_000);
      continue;
    }
    pannes = 0;
    appendFileSync(fichier(options.essai, 'jsonl'), `${JSON.stringify(observation)}\n`);
    const { reussi, problemes } = juger(question, observation);
    console.log(`${question.id} ${reussi ? 'réussie' : `manquée : ${problemes.join(' ; ')}`} (${observation.nbAppels} appel(s), ${(observation.dureeMs / 1000).toFixed(1)} s)`);
    i++;
  }
} finally {
  await fermerNavigateur();
  await application.close();
}
if (lireEssai(options.essai).length) {
  console.log('');
  afficherBilan();
}
process.exit(code);
