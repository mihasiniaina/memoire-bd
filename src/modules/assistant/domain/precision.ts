import { schema, texte } from './outil.js';

/** Question posée quand la demande est trop vague, avec des réponses à cliquer. */
export interface Precision {
  question: string;
  choix: string[];
}

const QUESTIONS_MAX = 3;
const CHOIX_MAX = 5;

export const DEMANDER_PRECISION = {
  nom: 'demander_precision',
  description:
    'Pose à l’utilisateur les questions qui manquent pour bien répondre, avec des réponses à cliquer. À appeler quand tu hésites entre plusieurs outils ou plusieurs sens. S’il manque seulement une valeur à un outil de lecture, utilise completer_demande. L’application affiche les questions et attend la réponse.',
  parametres: schema({
    questions: {
      type: 'array',
      description: `1 à ${QUESTIONS_MAX} questions, toutes dans le même appel. Seulement ce qui change la réponse.`,
      items: schema({
        question: texte('Question courte, par exemple « Que voulez-vous voir ? ».'),
        choix: {
          type: 'array',
          description: `2 à ${CHOIX_MAX} réponses courtes et concrètes, par exemple « Le total par utilisateur ». L’utilisateur peut aussi écrire la sienne.`,
          items: { type: 'string' },
        },
      }),
    },
  }),
};

const court = (valeur: unknown, longueur: number): string | null =>
  typeof valeur === 'string' && valeur.trim() ? valeur.trim().slice(0, longueur) : null;

/** Questions affichables, ou `null` si le modèle n'a pas respecté la forme demandée. */
export function lirePrecisions(bruts: unknown): Precision[] | null {
  const { questions } = (bruts ?? {}) as { questions?: unknown };
  if (!Array.isArray(questions) || questions.length === 0 || questions.length > QUESTIONS_MAX) return null;
  const lues: Precision[] = [];
  for (const brute of questions as unknown[]) {
    const { question, choix } = (brute ?? {}) as { question?: unknown; choix?: unknown };
    const libelle = court(question, 200);
    if (!libelle || !Array.isArray(choix)) return null;
    const uniques = [...new Set(choix.map((valeur) => court(valeur, 80)).filter((valeur) => valeur !== null))];
    if (uniques.length < 2) return null;
    lues.push({ question: libelle, choix: uniques.slice(0, CHOIX_MAX) });
  }
  return lues;
}

/** Forme gardée dans la conversation : relue par l'utilisateur et par le modèle. */
export const texteDesPrecisions = (precisions: readonly Precision[]): string =>
  precisions.map(({ question, choix }) => [question, ...choix.map((valeur) => `- ${valeur}`)].join('\n')).join('\n\n');
