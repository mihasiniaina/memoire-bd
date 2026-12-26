/**
 * Réponses du faux Gemini pour essayer la grille elle-même : il récite ce que la grille attend.
 * En mode « decalee », il récite la réponse de la question suivante : presque tout doit être jugé faux.
 */
import { readFileSync } from 'node:fs';
import { QUESTIONS, resoudre } from './questions.mjs';

const motif = (texte) => new RegExp(`^${texte.split(/\{\w+\}/).map((bout) => bout.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('(.+?)')}$`);
const feuilles = (valeur) => (valeur && typeof valeur === 'object' ? Object.values(valeur).flatMap(feuilles) : [valeur ?? '']);
const paires = (valeurs) => Object.entries(valeurs ?? {}).map(([parametre, valeur]) => ({ parametre, valeur: String(valeur) }));

const JOURNAL = `<h2>Journal</h2><ul id="liste"></ul><script type="module">
const { parUtilisateur } = await assistant.lire('resumer_journal', { du: '2026-12', au: '2026-12' });
for (const { libelle, nombre } of parUtilisateur) {
  const ligne = document.createElement('li');
  ligne.textContent = libelle + ' : ' + nombre;
  document.getElementById('liste').append(ligne);
}
</script>`;

/** @returns réponse du faux Gemini, ou null si la question n'est pas dans la grille. */
export function reciter(dite, resultat, outils, decalee) {
  const connues = QUESTIONS.filter((q) => motif(q.question).test(dite));
  if (connues.length === 0) return null;
  // La même question existe avec et sans certains droits : la consigne ne change pas, la liste d'outils si.
  const permise = (q) => (q.profil === 'consultation') === !outils.has('preparer_action');
  let trouvee = connues.find(permise) ?? connues[0];
  const enAttente = Number(dite.match(/\d{6}|\b\d{3}\b/)?.[0]);
  if (decalee) trouvee = QUESTIONS[(QUESTIONS.indexOf(trouvee) + 11) % QUESTIONS.length];
  const { attendu } = trouvee;
  const mois = new Date().toISOString().slice(0, 7);
  const valeurs = resoudre(attendu.valeurs ?? {}, { enAttente, mois });
  const appeler = (nom, args) => ({ nom, args });

  if (resultat?.name === 'signaler_limite' || (resultat && attendu.issue === 'lecture')) {
    return { texte: `Voici ce que j’ai lu : ${resultat.is_error ? resultat.result : feuilles(JSON.parse(resultat.result)).filter((v) => !/TOURNE|CONSIGNE/.test(v)).join(', ')}`, pause: 0 };
  }
  if (attendu.issue === 'element') {
    return resultat
      ? appeler('creer_element', { titre: 'Essai', html: attendu.essai === 'journal' ? JOURNAL : readFileSync(new URL(`../elements-essai/${attendu.essai}.html`, import.meta.url), 'utf8') })
      : appeler(attendu.outils[0], attendu.outils[0] === 'rechercher_attestations' ? { etat: 'EN_ATTENTE' } : { du: '2026-11', au: '2026-11' });
  }
  if (attendu.issue === 'carte') return appeler('preparer_action', { action: attendu.outil, valeurs: paires(valeurs) });
  if (attendu.issue === 'question') {
    const [outil] = attendu.outils;
    if (!outil) return appeler('demander_precision', { questions: [{ question: 'Que voulez-vous voir ?', choix: ['Le journal', 'Les attestations'] }] });
    if (attendu.action || trouvee.famille === 'action') return appeler('preparer_action', { action: outil, valeurs: paires(valeurs) });
    return appeler('completer_demande', { outil, valeurs: paires(valeurs), demander: ['etat', 'nom', 'ville'] });
  }
  if (attendu.issue === 'limite') {
    if (attendu.aussi && !resultat) return appeler(attendu.aussi.outil, attendu.aussi.valeurs);
    return appeler('signaler_limite', { outil: attendu.outil ?? (attendu.raison === 'fonction' ? 'aucun' : attendu.raison), demande: 'cette demande' });
  }
  if (attendu.issue === 'texte') return { texte: `Réponse simple : ${(attendu.contient ?? []).join(', ')}.`, pause: 0 };
  return appeler(attendu.outil, valeurs);
}
