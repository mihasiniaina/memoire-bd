import type { CodeErreur } from '../domain/erreurs.js';

export interface AppelOutil {
  id: string;
  nom: string;
  arguments: unknown;
}

export interface ResultatOutil {
  appel: AppelOutil;
  contenu: string;
  erreur: boolean;
}

/** Message enregistré : du texte seulement, quel que soit le fournisseur. */
export interface MessageTexte {
  auteur: 'utilisateur' | 'assistant';
  texte: string;
}

/**
 * Une étape de la réponse en cours : ce que le modèle a renvoyé (`brut`, à lui rendre
 * tel quel) et les résultats de ses appels. Jamais enregistrée.
 */
export interface EtapeOutils {
  brut: unknown;
  resultats: ResultatOutil[];
}

export interface DefinitionOutil {
  nom: string;
  description: string;
  parametres: object;
}

export interface DemandeModele {
  consigne: string;
  outils: DefinitionOutil[];
  messages: MessageTexte[];
  etapes: EtapeOutils[];
}

export interface ReponseModele {
  brut: unknown;
  appels: AppelOutil[];
  /** Présent si la réponse est incomplète ou refusée. */
  probleme?: CodeErreur;
  jetonsEntree: number;
  jetonsSortie: number;
}

/** Port vers le modèle de langage. Changer de fournisseur = écrire un autre adaptateur. */
export abstract class ModeleLangage {
  /**
   * `surTexte` reçoit la réponse au fil de l'eau.
   *
   * @throws ErreurAssistant si le fournisseur refuse ou ne répond pas.
   */
  abstract generer(
    demande: DemandeModele,
    surTexte: (morceau: string) => void,
    signal: AbortSignal,
  ): Promise<ReponseModele>;
}
