/** Ce que l'utilisateur lit quand l'assistant ne peut pas répondre : quoi, puis que faire. */
export interface ErreurLisible {
  titre: string;
  message: string;
  /** Vrai si reposer la même question a une chance de marcher. */
  reessayer: boolean;
}

/** Catalogue fermé : aucun message technique du fournisseur n'arrive jusqu'à l'écran. */
export const ERREURS = {
  LIMITE_MINUTE: {
    titre: 'Trop de demandes en même temps',
    message: 'Le service de l’assistant limite le nombre de demandes par minute. Attendez une minute, puis réessayez.',
    reessayer: true,
  },
  LIMITE_JOUR: {
    titre: 'Limite du jour atteinte',
    message:
      'L’assistant a utilisé toutes les demandes gratuites du jour, pour l’ensemble des utilisateurs. Il sera de nouveau disponible après 11 h, à la prochaine remise à zéro. L’application, elle, fonctionne normalement.',
    reessayer: false,
  },
  TROP_LONG: {
    titre: 'Conversation trop longue',
    message: 'Cette conversation contient trop de texte pour l’assistant. Commencez une nouvelle conversation.',
    reessayer: false,
  },
  REPONSE_COUPEE: {
    titre: 'Réponse incomplète',
    message: 'La réponse était trop longue et a été coupée. Posez une question plus précise, par exemple sur une période plus courte.',
    reessayer: false,
  },
  TROP_ETAPES: {
    titre: 'Demande trop complexe',
    message: 'L’assistant n’a pas terminé après plusieurs recherches. Posez une question à la fois.',
    reessayer: false,
  },
  BLOQUEE: {
    titre: 'Demande refusée par le service',
    message: 'Le service de l’assistant a refusé de traiter cette demande. Formulez-la autrement ou utilisez la page de l’application.',
    reessayer: false,
  },
  CONFIGURATION: {
    titre: 'Assistant mal configuré',
    message: 'L’assistant ne peut pas se connecter à son service. Prévenez un administrateur : la clé d’accès ou le modèle est à vérifier.',
    reessayer: false,
  },
  INDISPONIBLE: {
    titre: 'Assistant indisponible',
    message: 'Le service de l’assistant ne répond pas pour le moment. Réessayez dans quelques minutes.',
    reessayer: true,
  },
  REPONSE_INVALIDE: {
    titre: 'Réponse inutilisable',
    message: 'L’assistant a renvoyé une réponse que l’application ne peut pas lire. Réessayez, ou formulez la question autrement.',
    reessayer: true,
  },
  INTERNE: {
    titre: 'Erreur inattendue',
    message: 'Une erreur est survenue dans l’application. Réessayez ; si cela continue, prévenez un administrateur.',
    reessayer: true,
  },
} as const satisfies Record<string, ErreurLisible>;

export type CodeErreur = keyof typeof ERREURS;

/** Échec connu, désigné par son code dans le catalogue. */
export class ErreurAssistant extends Error {
  constructor(readonly code: CodeErreur) {
    super(code);
  }
}
