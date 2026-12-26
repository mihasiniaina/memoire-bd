/**
 * Faux service Gemini, pour le développement seulement : il permet d'essayer l'assistant sans clé.
 * Ses réponses sont écrites d'avance, d'après des mots de la question. Il ne comprend rien :
 * il prouve que l'application fonctionne, pas que le modèle répond bien.
 *
 *   node scripts/faux-gemini.mjs            écoute sur 127.0.0.1:3999
 *
 * Puis démarrer l'API avec :
 *   ASSISTANT_ACTIF=true GEMINI_API_KEY=factice GOOGLE_GEMINI_BASE_URL=http://127.0.0.1:3999
 *
 * Pannes : « simule » suivi de minute, jour, service, clé, coupée, illisible, boucle ou lent.
 * GRILLE=juste ou GRILLE=decalee : récite la grille de questions (`scripts/grille`), bien ou mal.
 * Les éléments interactifs de `elements-essai` sont écrits à la main, dans la forme demandée au modèle.
 */
import { readFileSync } from 'node:fs';
import http from 'node:http';
import { setTimeout as attendre } from 'node:timers/promises';
import { reciter } from './grille/recitant.mjs';

const PORT = Number(process.env.PORT ?? 3999);
const MOIS = ['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre'];
const PANNES = {
  minute: [429, 'rate_limit_exceeded'],
  jour: [429, 'quota_exceeded'],
  service: [503, 'service_unavailable'],
  cle: [401, 'authentication'],
};

const sansAccent = (texte) => texte.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const lire = (etape) => (etape.content ?? []).map(({ text }) => text ?? '').join('');
const dire = (texte) => ({ texte });
const appeler = (nom, args) => ({ nom, args });

/** Premier et dernier mois nommés (« octobre à décembre 2026 »), au format AAAA-MM. */
function periode(question) {
  const annee = question.match(/\b20\d\d\b/)?.[0];
  const trouves = [...question.matchAll(new RegExp(`\\b(${MOIS.join('|')})\\b`, 'g'))].map(([nom]) => MOIS.indexOf(nom) + 1);
  if (!annee || trouves.length === 0) return null;
  const mois = (numero) => `${annee}-${String(numero).padStart(2, '0')}`;
  return { du: mois(trouves[0]), au: mois(trouves.at(-1)) };
}

/** Un vrai modèle ne voit que les outils permis ; pour les autres, il signale la limite. */
const siPermis = (outils, nom, args, demande) =>
  outils.has(nom) ? appeler(nom, args) : appeler('signaler_limite', { outil: nom, demande });

/** Le modèle nomme l'outil et ce qu'il a compris ; l'application affiche les moyens de compléter. */
const completer = (outils, outil, valeurs, demande, demander = []) =>
  siPermis(outils, outil, null, demande).nom === outil
    ? appeler('completer_demande', { outil, valeurs: Object.entries(valeurs ?? {}).map(([parametre, valeur]) => ({ parametre, valeur })), demander })
    : siPermis(outils, outil, null, demande);

/** Phrase finale, avec les seuls chiffres renvoyés par l'outil. */
function conclure({ name, result, is_error: erreur }) {
  if (erreur) return dire(`Je n’ai pas pu lire ces données : ${result}`);
  const lu = JSON.parse(result);
  const lignes = (liste) => liste.slice(0, 5).map(({ libelle, nombre }) => `- ${libelle} : ${nombre}`).join('\n');
  if (name === 'resumer_journal') {
    return dire(`Journal ${lu.periode} : ${lu.total} actions.\n\nPar utilisateur :\n${lignes(lu.parUtilisateur)}\n\nActions les plus fréquentes :\n${lignes(lu.parAction)}`);
  }
  if (name === 'statistiques_attestations') {
    const { demandees, enAttente, validees, refusees, utilisees } = lu.synthese;
    return dire(`Sur cette période : ${demandees} attestations demandées.\n- En attente : ${enAttente}\n- Validées : ${validees}, dont ${utilisees} utilisées\n- Refusées : ${refusees}`);
  }
  if (name === 'lister_referentiel') {
    const noms = lu.elements.map(({ code, nom }) => `- ${[nom, code].filter(Boolean).join(', ')}`).join('\n');
    return dire(`${lu.total} éléments :\n${noms}`);
  }
  if (name === 'lire_notifications') {
    return dire(`${lu.nonLues} non lue(s). Les dernières :\n${lu.notifications.slice(0, 5).map(({ date, message }) => `- ${date} : ${message}`).join('\n')}`);
  }
  if (name === 'lire_attestation') {
    return dire(`Attestation ${lu.reference}, ${lu.beneficiaire} : ${lu.etat}.${lu.motifRefus ? ` Motif : ${lu.motifRefus}.` : ''}`);
  }
  if (name === 'lister_motifs_refus') return dire(`Motifs utilisés :\n${lu.motifs.map(({ libelle, utilisations }) => `- ${libelle} : ${utilisations}`).join('\n')}`);
  if (name === 'lister_agents') {
    const noms = lu.elements.slice(0, 10).map(({ nom, prenom, matricule, structure, service }) => `- ${nom} ${prenom} (${matricule}), ${[structure, service].filter(Boolean).join(', ')}`);
    return dire(`${lu.total} agent(s) :\n${noms.join('\n')}`);
  }
  if (name === 'rechercher_prestataires') {
    const noms = lu.elements.map(({ nom, ville, finConvention }) => `- ${nom}, ${ville}, convention jusqu’au ${finConvention.split('-').reverse().join('/')}`);
    return dire(`${lu.total} prestataire(s) trouvé(s) :\n${noms.slice(0, 10).join('\n')}`);
  }
  if (Array.isArray(lu.elements)) return dire(`${lu.total} résultat(s) trouvé(s), ${lu.elements.length} lu(s).`);
  return dire('Voici ce que j’ai trouvé.');
}

/** Référentiels reconnus : [mots, action de création, action de modification, paramètre, nom, code]. */
const REFERENTIELS = [
  [/lieu/, 'creer_lieu', 'modifier_lieu', 'lieu', 'nom'],
  [/prestation/, 'creer_prestation', 'modifier_prestation', 'prestation', 'nom'],
  [/cat[ée]gorie d.agent/, 'creer_categorie_agent', 'modifier_categorie_agent', 'categorieAgent', 'codeCategory'],
  [/cat[ée]gorie de prestataire/, 'creer_categorie_prestataire', 'modifier_categorie_prestataire', 'categoriePrestataire', 'nom'],
  [/agence/, 'creer_agence', 'modifier_agence', 'agence', 'nomAgence', 'codeAgence'],
  [/direction/, 'creer_direction', 'modifier_direction', 'direction', 'nomDirection', 'codeDirection'],
  [/service/, 'creer_service', 'renommer_service', 'service', 'nomService', 'codeService'],
];

/** « ajoute le lieu X », « renomme le lieu X en Y », « rattache le service X à la direction Y ». */
function modifier(question, outils) {
  const verbe = question.match(/ajoute\w*|cr[ée]e\w*|renomme\w*|modifie\w*|rattache\w*/i)?.[0].toLowerCase();
  if (!verbe) return null;
  const suite = question.slice(question.toLowerCase().indexOf(verbe) + verbe.length);
  const [reconnu] = REFERENTIELS.map((r) => [r, suite.toLowerCase().match(r[0])]).filter(([, m]) => m).sort(([, a], [, b]) => a.index - b.index);
  if (!reconnu) return appeler('signaler_limite', { outil: 'aucun', demande: 'modifier ces données' });
  const [[, creer, renommer, element, nom, code], mots] = reconnu;
  const reste = suite.slice(mots.index + mots[0].length).trim().replace(/[.?!]+$/, '');
  const trouver = (motif) => reste.match(motif)?.[1]?.trim();
  let action = renommer;
  let valeurs = { [element]: trouver(/^(.+?)(?:\s+en\s|$)/i), [nom]: trouver(/\sen\s+(.+)$/i) };
  if (/^(ajoute|cr)/.test(verbe)) {
    action = creer;
    valeurs = { [nom]: trouver(/^(?!code\s|dans\s)(.+?)(?:\s+code\s|\s+dans\s|$)/i), ...(code && { [code]: trouver(/code\s+(\S+)/i) }) };
    if (code === 'codeService') valeurs.codeDirection = trouver(/direction\s+(.+)$/i);
  } else if (verbe.startsWith('rattache')) {
    action = 'rattacher_service';
    valeurs = { service: trouver(/^(.+?)(?:\s+à\s|$)/i), codeDirection: trouver(/direction\s+(.+)$/i) };
  }
  if (!outils.has('preparer_action')) return appeler('signaler_limite', { outil: action, demande: 'modifier des données' });
  const connues = Object.entries(valeurs).filter(([, valeur]) => valeur).map(([parametre, valeur]) => ({ parametre, valeur }));
  return appeler('preparer_action', { action, valeurs: connues });
}

/** Décisions : [verbe, action, autres valeurs dites]. */
const DECISIONS = [
  [/^(valide|approuve)/, 'valider_attestation'],
  [/^(refuse|rejette)/, 'refuser_attestation', (dit) => ({ motif: dit(/motif\s*:?\s+(.+)$/i) })],
  [/^(utilise|simule)/, 'simuler_utilisation', (dit) => ({ dateUtilisation: dit(/(\d\d\/\d\d\/\d{4})/) })],
  [/^(modifie|corrige|change)/, 'modifier_attestation', (dit) => ({ servicePrestataire: dit(/service\s+(.+)$/i), datePEC: dit(/(\d\d\/\d\d\/\d{4})/) })],
];

/** « valide l'attestation 412 », « demande une attestation pour X chez Y, prestation Z », « modifie l'observation de X ». */
function agirSurAttestation(question, outils) {
  const phrase = question.trim().replace(/[.?!]+$/, '');
  const dit = (motif) => phrase.match(motif)?.[1]?.trim();
  let action;
  let valeurs = {};
  if (/observation/i.test(phrase)) {
    action = 'modifier_observation';
    valeurs = { idpBeneficiaire: dit(/observation\s+(?:de |d.)(.+?)(?:\s+en\s|$)/i), observationIDP: dit(/\sen\s+(.+)$/i) };
    if (/^efface/i.test(phrase)) valeurs.observationIDP = '';
  } else if (/attestation/i.test(phrase) && /^(demande|cr[ée]e)/i.test(phrase)) {
    action = 'demander_attestation';
    valeurs = {
      idpBeneficiaire: dit(/pour\s+(.+?)(?:\s+chez\s|,|$)/i), prestataireID: dit(/chez\s+(.+?)(?:,|\s+le\s|$)/i),
      prestationID: dit(/prestation\s+(.+?)(?:,|\s+le\s|$)/i), datePEC: dit(/(\d\d\/\d\d\/\d{4})/),
    };
  } else if (/attestation/i.test(phrase)) {
    const [, nom, autres] = DECISIONS.find(([verbe]) => verbe.test(sansAccent(phrase))) ?? [];
    if (!nom) return null;
    action = nom;
    valeurs = { attestation: dit(/attestation\s+(?:n°\s*)?((?:\d{4}\s*-\s*)?\d+)/i) ?? dit(/attestation\s+de\s+(.+?)(?:,|$)/i), ...autres?.(dit) };
  }
  if (!action) return null;
  if (!outils.has('preparer_action')) return appeler('signaler_limite', { outil: action, demande: 'agir sur une attestation' });
  const connues = Object.entries(valeurs).filter(([, valeur]) => valeur !== undefined).map(([parametre, valeur]) => ({ parametre, valeur }));
  // Un vrai modèle peut demander plusieurs décisions d'un coup : l'application n'en prépare qu'une.
  return { ...appeler('preparer_action', { action, valeurs: connues }), fois: /toutes/i.test(phrase) ? 2 : 1 };
}

/** « ajoute la radiologie à X », « retire la radiologie de X », « prolonge la convention de X jusqu'au … ». */
function agirSurPrestataire(question, outils) {
  const phrase = question.trim().replace(/[.?!]+$/, '');
  const dit = (motif) => phrase.match(motif)?.[1]?.trim();
  const preparer = (action, valeurs) =>
    outils.has('preparer_action')
      ? appeler('preparer_action', { action, valeurs: Object.entries(valeurs).flatMap(([parametre, valeur]) => [valeur ?? []].flat().map((une) => ({ parametre, valeur: une }))) })
      : appeler('signaler_limite', { outil: action, demande: 'modifier un prestataire' });
  /** Le modèle calcule lui-même la date écrite en français. */
  const jour = (motif) => dit(motif)?.split('/').reverse().join('-');
  if (/^(ajoute|cr[ée]e)\w*\s+(le|un)\s+prestataire/i.test(phrase)) {
    return preparer('creer_prestataire', {
      nom: dit(/prestataire\s+([^,]+)/i),
      statut: /priv[ée]/i.test(phrase) ? 'PRIVE' : /public/i.test(phrase) ? 'PUBLIC' : undefined,
      categorieID: dit(/cat[ée]gorie\s+([^,]+)/i), lieuID: dit(/,\s+à\s+([^,]+)/i),
      nif: dit(/NIF\s+([^,]+)/), stat: dit(/STAT\s+([^,]+)/), adresse: dit(/adresse\s+([^,]+)/i),
      dateDebutConvention: jour(/\bdu\s+(\d\d\/\d\d\/\d{4})/), dateFinConvention: jour(/\bau\s+(\d\d\/\d\d\/\d{4})/),
      prestations: dit(/prestations\s*:?\s+(.+)$/i)?.split(/\s*(?:,|\bet\b)\s*/),
    });
  }
  if (/^remplace\w*.*convention/i.test(phrase)) return preparer('remplacer_convention', { prestataireID: dit(/convention\s+(?:de la |du |de |d.)(.+)$/i) });
  const fin = jour(/jusqu.au\s+(\d\d\/\d\d\/\d{4})/i);
  const ecart = phrase.match(/^(ajoute|retire)\w*\s+(?:la |le |les |l.)?(.+?)\s+(?:à la |à |au |de la |du |de )prestataire\s+(.+?)(?:\s+et prolonge.*)?$/i);
  if (ecart) {
    const [, verbe, noms, prestataireID] = ecart;
    const parametre = /^a/i.test(verbe) ? 'prestationsAjoutees' : 'prestationsRetirees';
    return preparer('modifier_prestataire', { prestataireID, [parametre]: noms.split(/\s*(?:,|\bet\b)\s*(?:la |le |les |l.)?/), dateFinConvention: fin });
  }
  if (/^prolonge/i.test(phrase)) return preparer('modifier_prestataire', { prestataireID: dit(/prestataire\s+(.+?)\s+jusqu/i), dateFinConvention: fin });
  if (/^(modifie|corrige|change)\w*.*prestataire/i.test(phrase)) {
    return preparer('modifier_prestataire', { prestataireID: dit(/prestataire\s+([^,]+)/i), nif: dit(/NIF\s+([^,]+)/), adresse: dit(/adresse\s+([^,]+)/i) });
  }
  if (/^(montre|affiche|ouvre)\w*.*(prestataire|convention)/i.test(phrase)) {
    return completer(outils, 'afficher_prestataire', phrase.match(/(?:prestataire|convention de(?: la)?)\s+(.+)$/i) ? { prestataireID: dit(/(?:prestataire|convention de(?: la)?)\s+(.+)$/i) } : {}, 'afficher un prestataire');
  }
  const etat = [[/expir[ée]e/i, 'EXPIREE'], [/expire|renouveler/i, 'A_RENOUVELER']].find(([mot]) => /convention/i.test(phrase) && mot.test(phrase))?.[1];
  if (etat) return siPermis(outils, 'rechercher_prestataires', { nom: null, ville: null, prestation: null, convention: etat }, 'chercher un prestataire');
  return null;
}

/** « crée l'agent X, …, à l'agence Y », « X passe à l'agence Y », « ajoute un conjoint à X : … », « change la carte de X ». */
function agirSurAgent(question, outils) {
  const phrase = question.trim().replace(/’/g, "'").replace(/[.?!]+$/, '');
  const dit = (motif) => phrase.match(motif)?.[1]?.trim();
  const jour = (motif) => dit(motif)?.split('/').reverse().join('-');
  const preparer = (action, valeurs) =>
    outils.has('preparer_action')
      ? appeler('preparer_action', { action, valeurs: Object.entries(valeurs).filter(([, valeur]) => valeur !== undefined).map(([parametre, valeur]) => ({ parametre, valeur })) })
      : appeler('signaler_limite', { outil: action, demande: 'modifier un agent ou sa famille' });
  /** Un vrai modèle sépare le nom du prénom. */
  const identite = (complet) => {
    const [nom, ...prenom] = (complet ?? '').split(/\s+/).filter(Boolean);
    return { nom, prenom: prenom.join(' ') || undefined };
  };
  const personne = {
    sexe: /f[ée]minin|femme/i.test(phrase) ? 'FEMININ' : /masculin|homme/i.test(phrase) ? 'MASCULIN' : undefined,
    dateNaissance: jour(/n[ée]e? le (\d\d\/\d\d\/\d{4})/i),
  };
  const structure = dit(/(?:agence|direction)\s+([^,]+?)(?=,|$)/i);
  const situation = {
    structureID: structure, codeService: dit(/service\s+([^,]+)/i), fonction: dit(/fonction\s+([^,]+)/i),
    statutPEC: dit(/statut\s+([^,]+)/i), categorieID: dit(/cat[ée]gorie\s+([^,]+)/i), observationMatricule: dit(/observation\s+([^,]+)/i),
  };
  if (/^(cr[ée]e|ajoute)\w*\s+(l'|un )agent/i.test(phrase)) {
    return preparer('creer_agent', {
      ...identite(dit(/agent\s+([^,]+)/i)), ...personne, ...situation, matricule: dit(/matricule\s+([^,]+)/i), dateEntree: jour(/entr[ée]e? le (\d\d\/\d\d\/\d{4})/i),
      backOfficeFrontOffice: /retrait[ée]/i.test(phrase) ? 'RETRAITE' : undefined,
    });
  }
  const membre = /conjoint/i.test(phrase) ? 'conjoint' : /enfant/i.test(phrase) ? 'enfant' : null;
  if (membre && /^ajoute/i.test(phrase)) {
    return preparer(`ajouter_${membre}`, { agent: dit(/\s(?:à|de)\s+(?:l'agent\s+)?([^:,]+)/i), ...identite(dit(/:\s*([^,]+)/)), ...personne });
  }
  if (/^(change|remplace)\w*.*carte (professionnelle|sociale)/i.test(phrase)) {
    const qui = dit(/carte \w+ (?:de l'agent |du conjoint |de l'enfant |du |de |d')(.+)$/i);
    if (/professionnelle/i.test(phrase)) return preparer('changer_carte_professionnelle', { agent: qui });
    return preparer(`changer_carte_${membre ?? 'enfant'}`, { personne: qui });
  }
  const retraite = dit(/^(?:mets |met )?(?:l'agent )?(.*?)\s*(?:à la retraite|passe en retraite|prend sa retraite)/i);
  if (retraite !== undefined) return preparer('mettre_a_la_retraite', { agent: retraite || undefined });
  const mute = dit(/^(?:l'agent )?(.+?) passe (?:à|au)\s/i);
  if (mute) return preparer('modifier_agent', { agent: mute, ...situation });
  const modifie = phrase.match(/^(?:modifie|corrige)\w*\s+(?:l'|le )?(agent|conjoint|enfant)\s*([^,:]*)/i);
  if (modifie) {
    const [, quoi, nom] = modifie;
    const donnees = { ...identite(dit(/nouveau nom\s+([^,]+)/i)), ...personne };
    return /agent/i.test(quoi)
      ? preparer('modifier_agent', { agent: nom || undefined, ...donnees, ...situation })
      : preparer(`modifier_${quoi.toLowerCase()}`, { personne: nom || undefined, ...donnees });
  }
  if (/^(montre|affiche|ouvre)\w*.*(agent|famille|fiche de|carte de)/i.test(phrase)) {
    const qui = dit(/(?:l'agent|famille de|fiche de|carte de)\s+(.+?)(?: et sa famille)?$/i);
    return completer(outils, 'afficher_agent', qui ? { agent: qui } : {}, 'afficher un agent');
  }
  if (/^(liste|quels|qui sont).*(agents|retrait[ée]s)/i.test(phrase) && !/cat[ée]gorie/i.test(phrase)) {
    const situationAgent = /retrait[ée]s/i.test(phrase) ? 'RETRAITE' : null;
    return siPermis(outils, 'lister_agents', { structure: structure ?? null, service: situation.codeService ?? null, situation: situationAgent }, 'lister les agents');
  }
  return null;
}

/** Données jointes par l'application après un choix fait à l'écran. */
const JOINTES = /\n\n\[Données lues par l’application avec (\w+)\]\n([^]*)$/;

/** Code de l'élément ouvert, joint à la question par l'application. */
const OUVERT = /\n\n\[Élément ouvert à l’écran : « (.*) »\]\n([^]*)$/;
const ELEMENTS = [
  [/aide-moi a traiter les attestations/, 'traiter', 'Attestations en attente'],
  [/compare les prestataires/, 'comparer', 'Comparaison des prestataires'],
  [/prepare une demande d.attestation/, 'demander', 'Demande d’attestation'],
  [/choisir un prestataire/, 'detail', 'Prestataires'],
  [/element en panne/, 'panne', 'Élément en panne'],
  [/element sans fin/, 'boucle', 'Élément sans fin'],
];

function creerElement(question, ouvert, outils) {
  if (!outils.has('creer_element')) return null;
  const creer = (titre, html) => appeler('creer_element', { titre, html });
  const lireElement = (nom) => readFileSync(new URL(`./elements-essai/${nom}.html`, import.meta.url), 'utf8');
  if (/corrige l.element/.test(question)) return creer(ouvert?.[1] ?? 'Élément corrigé', '<p>Élément corrigé.</p>');
  const connu = ELEMENTS.find(([motif]) => motif.test(question));
  if (connu) return creer(connu[2], lireElement(connu[1]));
  if (/ajoute la date de demande/.test(question)) {
    if (!ouvert) return dire('Ouvrez d’abord l’élément à modifier : cliquez sur son nom dans la conversation.');
    return creer(ouvert[1], ouvert[2].replace('<th>Date</th>', '<th>Date</th><th>Demandée le</th>').replace(', cellule(boutons)', ", cellule(new Date(a.demandeeLe).toLocaleDateString('fr-FR')), cellule(boutons)"));
  }
  return null;
}

function choisir({ input: recu, tools = [] }) {
  const ouvert = recu.filter(({ type }) => type === 'user_input').map(lire).at(-1)?.match(OUVERT);
  const input = recu.map((etape) => (etape.type === 'user_input' ? { ...etape, content: [{ type: 'text', text: lire(etape).replace(OUVERT, '') }] } : etape));
  const outils = new Set(tools.map(({ name }) => name));
  const questions = input.filter(({ type }) => type === 'user_input').map(lire);
  const jointes = questions.at(-1)?.match(JOINTES);
  const derniere = sansAccent((questions.at(-1) ?? '').replace(JOINTES, ''));
  const resultat = input.at(-1)?.type === 'function_result' ? input.at(-1) : null;

  if (process.env.GRILLE) {
    const recitee = reciter(questions.at(-1) ?? '', resultat, outils, process.env.GRILLE === 'decalee');
    if (recitee) return recitee;
  }
  const derniereQuestion = questions.at(-1) ?? '';
  const demandee = resultat || jointes ? null : (agirSurAttestation(derniereQuestion, outils) ?? agirSurAgent(derniereQuestion, outils) ?? agirSurPrestataire(derniereQuestion, outils));
  const element = resultat || jointes ? null : creerElement(derniere, ouvert, outils);
  if (element) return element;
  if (demandee) return demandee;
  const panne = derniere.match(/simule\w*\s+.*?\b(minute|jour|service|cle|coupee|illisible|boucle|lent)/)?.[1];
  if (panne === 'boucle') return appeler('resumer_journal', { du: '2026-12', au: '2026-12' });
  if (panne === 'lent') return { ...dire('Je réponds lentement, mot après mot. '.repeat(40)), pause: 250 };
  if (panne) return { panne };
  if (resultat) return conclure(resultat);
  if (jointes) return conclure({ name: jointes[1], result: jointes[2], is_error: !/^[{[]/.test(jointes[2]) });

  // La réponse à une question de précision ne répète pas le sujet : on le cherche juste avant.
  const connu = /journal|attestation|statistique|prestation|personne|agent|prestataire|clinique/;
  const contexte = connu.test(derniere) || !periode(derniere) ? derniere : `${sansAccent(questions.at(-2) ?? '')} ${derniere}`;
  const mois = periode(contexte);
  if (/\b(role|droit|permission|compte|groupe|invit)/.test(derniere)) return appeler('signaler_limite', { outil: 'roles', demande: 'gérer les droits' });
  if (/supprim/.test(derniere)) return appeler('signaler_limite', { outil: 'suppression', demande: 'supprimer un élément' });
  if (/^(oui|confirme)/.test(derniere)) return dire('Pour confirmer, cliquez sur le bouton « Confirmer » de la carte.');
  const modification = modifier(questions.at(-1) ?? '', outils);
  if (modification) return modification;
  if (/valide[rz]?\b|refuse[rz]?\b/.test(derniere)) return appeler('signaler_limite', { outil: 'aucun', demande: 'modifier des données' });
  if (/motifs? de refus/.test(derniere)) return siPermis(outils, 'lister_motifs_refus', {}, 'voir les motifs de refus');
  if (/(montre|affiche|ouvre|imprime|telecharge|pdf).*(journal|attestation \d|attestation$|une attestation)/.test(derniere)) {
    const [nom, valeurs] = /journal/.test(derniere) ? ['afficher_journal', mois] : ['afficher_attestation', null];
    const numero = derniere.match(/attestation\s+(?:20\d\d\s*-\s*)?0*(\d+)/)?.[1];
    const connu = valeurs ?? (numero && { attestation: Number(numero) });
    return connu ? siPermis(outils, nom, connu, 'afficher un document') : completer(outils, nom, {}, 'afficher un document');
  }
  const dossier = derniere.match(/(?:pourquoi|detail|dossier).*attestation\s+(?:20\d\d\s*-\s*)?0*(\d+)/)?.[1];
  if (dossier) return siPermis(outils, 'lire_attestation', { attestation: Number(dossier) }, 'lire une attestation');
  if (/notification/.test(derniere)) return appeler('lire_notifications', { statut: null });
  const liste = derniere.match(/(?:liste|quels|quelles).*?(lieux|prestations|categories d.agents|categories de prestataires|agences|directions|services)/)?.[1];
  if (liste) return appeler('lister_referentiel', { liste: liste.replace(/ d. ?| de /, '_') });
  if (/liste de reference/.test(derniere)) return completer(outils, 'lister_referentiel', {}, 'voir une liste');
  if (/hesite/.test(derniere)) {
    return appeler('demander_precision', { questions: [{ question: 'Que voulez-vous voir ?', choix: ['Le journal de décembre 2026', 'Les attestations de décembre 2026'] }] });
  }
  if (/prestations? /.test(derniere) && /recu/.test(derniere)) {
    const nom = (questions.at(-1).match(/\p{Lu}\p{L}+/gu) ?? []).slice(1).find((mot) => !MOIS.includes(sansAccent(mot)));
    return completer(outils, 'statistiques_beneficiaire', { ...(nom && { idpBeneficiaire: nom }), ...mois }, 'voir les prestations d’une personne');
  }
  if (/journal/.test(contexte)) {
    return mois ? siPermis(outils, 'resumer_journal', mois, 'récapituler le journal') : completer(outils, 'resumer_journal', {}, 'récapituler le journal');
  }
  if (/(suis|suivre|liste).*attestation/.test(derniere)) return completer(outils, 'rechercher_attestations', mois, 'suivre les attestations', ['etat', 'prestataireID', 'du']);
  if (/attestation|statistique/.test(contexte)) {
    return mois ? siPermis(outils, 'statistiques_attestations', mois, 'lire les statistiques') : completer(outils, 'statistiques_attestations', {}, 'lire les statistiques');
  }
  const cherche = (questions.at(-1) ?? '').trim().split(/\s+/).at(-1).replace(/[^\p{L}\d-]/gu, '');
  if (/^(cherche|trouve)\w* (un|une) (prestataire|clinique)\W*$/.test(derniere)) return completer(outils, 'rechercher_prestataires', {}, 'chercher un prestataire', ['nom', 'ville', 'prestation']);
  if (/^(cherche|trouve)\w* (un|une) (personne|agent)\W*$/.test(derniere)) return completer(outils, 'rechercher_personnes', {}, 'chercher une personne');
  if (/prestataire|clinique/.test(derniere)) return siPermis(outils, 'rechercher_prestataires', { nom: null, ville: cherche, prestation: null, convention: null }, 'chercher un prestataire');
  if (/personne|agent/.test(derniere)) return siPermis(outils, 'rechercher_personnes', { recherche: cherche }, 'chercher une personne');
  if (/bonjour|merci|que sais-tu/.test(derniere)) return dire('Bonjour. Je peux récapituler le journal, donner les chiffres des attestations, chercher une personne ou un prestataire.');
  return appeler('signaler_limite', { outil: 'hors_champ', demande: (questions.at(-1) ?? '').slice(0, 100) });
}

async function repondre(reponse, demande) {
  const { texte, nom, args, panne, pause = 25, fois = 1 } = choisir(demande);
  if (PANNES[panne]) {
    const [statut, code] = PANNES[panne];
    reponse.writeHead(statut, { 'Content-Type': 'application/json' });
    return reponse.end(JSON.stringify({ error: { code, message: 'Message technique du fournisseur.' } }));
  }
  reponse.writeHead(200, { 'Content-Type': 'text/event-stream' });
  const envoyer = (evenement) => reponse.write(`data: ${JSON.stringify(evenement)}\n\n`);
  const finir = (status) => {
    const usage = { total_input_tokens: Math.round(JSON.stringify(demande).length / 4), total_output_tokens: 50, total_thought_tokens: 10 };
    envoyer({ event_type: 'interaction.completed', interaction: { id: 'factice', status, usage } });
    reponse.end();
  };
  envoyer({ event_type: 'step.start', index: 0, step: { type: 'thought' } });
  envoyer({ event_type: 'step.delta', index: 0, delta: { type: 'thought_signature', signature: 'factice' } });
  envoyer({ event_type: 'step.stop', index: 0 });
  if (nom) {
    for (let index = 1; index <= fois; index++) {
      envoyer({ event_type: 'step.start', index, step: { type: 'function_call', id: `appel-${Date.now()}-${index}`, name: nom, arguments: {} } });
      // Les arguments arrivent en morceaux, comme avec le vrai service.
      for (const morceau of JSON.stringify(args).match(/.{1,12}/gsu)) {
        envoyer({ event_type: 'step.delta', index, delta: { type: 'arguments_delta', arguments: morceau } });
      }
      envoyer({ event_type: 'step.stop', index });
    }
    return finir('requires_action');
  }
  if (panne === 'illisible') return reponse.end('data: {"event_type":"step.delta","index":9,"delta":{"type":"text","text":"?"}}\n\n');
  envoyer({ event_type: 'step.start', index: 1, step: { type: 'model_output' } });
  for (const mot of (texte ?? 'Voici le début de la réponse, qui va être').match(/\S+\s*/gu)) {
    if (reponse.destroyed) return console.log('  arrêté : l’application a coupé la connexion');
    envoyer({ event_type: 'step.delta', index: 1, delta: { type: 'text', text: mot } });
    if (pause) await attendre(pause);
  }
  return finir(panne === 'coupee' ? 'incomplete' : 'completed');
}

http
  .createServer(async (requete, reponse) => {
    try {
      requete.setEncoding('utf8');
      let corps = '';
      for await (const morceau of requete) corps += morceau;
      const demande = JSON.parse(corps);
      // Jamais la question ni les données : seulement la forme de la demande.
      console.log(`${requete.method} ${requete.url} : ${demande.input.length} étapes, ${demande.tools?.length ?? 0} outils`);
      await repondre(reponse, demande);
    } catch (erreur) {
      console.error('Demande illisible :', erreur.message);
      if (!reponse.headersSent) reponse.writeHead(400, { 'Content-Type': 'application/json' });
      reponse.end(JSON.stringify({ error: { code: 'invalid_request' } }));
    }
  })
  .listen(PORT, '127.0.0.1', () => console.log(`Faux Gemini sur http://127.0.0.1:${PORT}`));
