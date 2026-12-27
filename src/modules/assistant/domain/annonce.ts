import type { ActionAssistant } from '../../../generated/prisma/client.js';

/** Début des messages que l'application écrit pour le modèle. Lui ne doit jamais en écrire. */
export const MARQUE_SUIVI = '[Suivi de l’application]';

const FAIT = /\b(?:ai|a|ont|est|sont) (?:bien |maintenant |desormais |deja )?(?:ete )?(?:bien )?(?:ajoute|cree|modifie|mis|enregistre|valide|refuse|utilise|note|prolonge|remplace|confirme|execute|effectue)e?s?\b|\bc'est (?:bien )?(?:fait|bon|enregistre|confirme|valide)\b|\b(?:executee|effectuee)\b/;

const simplifier = (texte: string) => texte.normalize('NFD').replace(/\p{M}/gu, '').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').toLowerCase();

export const imiteUnSuivi = (texte: string): boolean => /\[\s*suivi de l'application/.test(simplifier(texte));

/** « Le lieu a bien été ajouté » alors que la carte attend. Une phrase qui renvoie au bouton n'est pas une annonce. */
export const annonceUneAction = (texte: string): boolean => {
  const simple = simplifier(texte);
  return FAIT.test(simple) && !simple.includes('confirmer');
};

export type DerniereAction = Pick<ActionAssistant, 'statut' | 'resultat' | 'expireLe'>;

export const DEJA_AFFICHEE = 'La carte est déjà affichée plus haut : appuyez sur « Confirmer » pour lancer l’action.';

/** Ce qui s'est vraiment passé, dit par l'application à la place du modèle. */
export function etatReel(action: DerniereAction | null): string {
  if (!action) return 'Rien n’a été fait. Une action ne se lance qu’avec le bouton « Confirmer » de sa carte.';
  if (action.statut !== 'EN_ATTENTE') return action.resultat ?? 'Cette action est en cours. Regardez sa carte, plus haut.';
  return action.expireLe > new Date() ? DEJA_AFFICHEE : 'Rien n’a été fait : la carte a expiré. Refaites la demande.';
}
