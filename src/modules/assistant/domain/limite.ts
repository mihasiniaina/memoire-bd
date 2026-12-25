import { CATALOGUE_PERMISSIONS } from '../../securite/permissions/permission-catalog.js';
import { PERMISSIONS, type PermissionCode } from '../../securite/permissions/permission-codes.js';
import { droitsExiges, schema, texte, type Outil } from './outil.js';

/** Raison affichée quand l'assistant ne fait pas ce qui est demandé. */
export interface Limite {
  titre: string;
  message: string;
  /** Page où faire la demande, si l'utilisateur y a accès. */
  page?: PageLimite;
}

export const PAGES_LIMITE = ['UTILISATEURS_ET_DROITS', 'DEMANDES_SUPPRESSION'] as const;
export type PageLimite = (typeof PAGES_LIMITE)[number];

const NOMS = new Map(CATALOGUE_PERMISSIONS.map(({ code, nom }) => [code, nom]));

/** Noms français des permissions absentes. */
export const nommerManquants = (exiges: readonly PermissionCode[], permissions: readonly string[]): string[] =>
  [...new Set(exiges)].filter((code) => !permissions.includes(code)).map((code) => NOMS.get(code) ?? code);

/** Noms français des permissions qui manquent pour cet outil. */
export const droitsManquants = (outil: Outil, permissions: readonly string[]): string[] =>
  nommerManquants(droitsExiges(outil), permissions);

/** Le texte vient du catalogue des permissions, jamais du modèle. */
export const limiteDroit = (outil: Outil, manquants: readonly string[]): Limite => ({
  titre: 'Accès refusé',
  message:
    `« ${outil.titre} » demande ${manquants.length > 1 ? 'des droits' : 'un droit'} que vous n’avez pas : ` +
    `${manquants.map((nom) => `« ${nom} »`).join(', ')}. ` +
    `Demandez-${manquants.length > 1 ? 'les' : 'le'} à un administrateur.`,
});

/** `demande` est résumée par le modèle : seul texte qui ne vient pas du serveur, donc borné. */
const abreger = (demande: string): string => {
  const propre = demande.replace(/\s+/g, ' ').replace(/[\s.?!…]+$/, '').trim() || 'cette demande';
  return propre.length > 150 ? `${propre.slice(0, 149)}…` : propre;
};

export const limiteFonction = (demande: string): Limite => ({
  titre: 'Fonction non disponible',
  message: `L’assistant n’a pas de fonction pour : ${abreger(demande)}. Rien n’a été fait. Utilisez la page correspondante de l’application.`,
});

/** Valeur donnée par le modèle quand la demande ne concerne pas l'application. */
export const HORS_CHAMP = 'hors_champ';

/** `possibles` : fonctions permises à cet utilisateur, pour lui dire quoi demander à la place. */
export const limiteChamp = (demande: string, possibles: readonly string[]): Limite => ({
  titre: 'Hors de mon champ d’action',
  message:
    `Je réponds seulement sur la gestion des frais médicaux de la CEM dans cette application. Je ne peux donc pas traiter : ${abreger(demande)}. Rien n’a été fait.` +
    (possibles.length ? ` Vous pouvez par exemple me demander de : ${possibles.join(', ')}.` : ''),
});

const { utilisateurs, invitations, roles, groupes, suppression } = PERMISSIONS;
/** Demandes jamais traitées par l'assistant : aucune fonction n'existe, le message est fixe. */
const RESERVEES: Record<string, Limite & { page: PageLimite; acces: readonly PermissionCode[] }> = {
  roles: {
    titre: 'À faire dans « Utilisateurs et droits »',
    message:
      'Pour plus de sécurité, les rôles, les droits, les comptes, les groupes et les invitations se gèrent dans la page « Utilisateurs et droits », pas avec l’assistant. Rien n’a été fait.',
    page: 'UTILISATEURS_ET_DROITS',
    acces: [utilisateurs.lire, invitations.lire, roles.lire, groupes.lire],
  },
  suppression: {
    titre: 'À faire dans la page de l’élément',
    message:
      'L’assistant ne traite pas les suppressions. Demandez-la depuis la page de l’élément à supprimer ; elle est ensuite suivie dans « Demandes de suppression ». Rien n’a été fait.',
    page: 'DEMANDES_SUPPRESSION',
    acces: [suppression.lire],
  },
};

/** Message fixe d'une demande réservée aux pages, avec le lien si la page est accessible. */
export function limiteReservee(sujet: unknown, permissions: readonly string[]): Limite | null {
  if (typeof sujet !== 'string' || !Object.hasOwn(RESERVEES, sujet)) return null;
  const { acces, page, ...limite } = RESERVEES[sujet];
  return acces.some((code) => permissions.includes(code)) ? { ...limite, page } : limite;
}

/**
 * Outil toujours fourni : le modèle y déclare ce qu'il ne peut pas faire, au lieu de
 * l'expliquer à sa façon. Le serveur vérifie la raison et écrit le message.
 */
export const SIGNALER_LIMITE = {
  nom: 'signaler_limite',
  description:
    'À appeler dès que la demande exige un outil interdit à l’utilisateur (liste « Outils interdits »), une fonction qui n’existe pas, ou sort de ton champ d’action. L’application affiche alors elle-même l’explication.',
  parametres: schema({
    outil: texte('Nom exact de l’outil interdit, ou « aucun » si la demande concerne l’application mais qu’aucun outil ne correspond, « roles » pour les rôles, droits, comptes, groupes et invitations, « suppression » pour toute suppression, ou « hors_champ » si elle ne concerne pas la gestion des frais médicaux de la CEM.'),
    demande: texte('Ce que l’utilisateur voulait faire, en quelques mots, sans donnée personnelle.'),
  }),
};
