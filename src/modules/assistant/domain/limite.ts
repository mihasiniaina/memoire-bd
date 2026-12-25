import { CATALOGUE_PERMISSIONS } from '../../securite/permissions/permission-catalog.js';
import type { PermissionCode } from '../../securite/permissions/permission-codes.js';
import { droitsExiges, schema, texte, type Outil } from './outil.js';

/** Raison affichée quand l'assistant ne fait pas ce qui est demandé. */
export interface Limite {
  titre: string;
  message: string;
}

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

/**
 * Outil toujours fourni : le modèle y déclare ce qu'il ne peut pas faire, au lieu de
 * l'expliquer à sa façon. Le serveur vérifie la raison et écrit le message.
 */
export const SIGNALER_LIMITE = {
  nom: 'signaler_limite',
  description:
    'À appeler dès que la demande exige un outil interdit à l’utilisateur (liste « Outils interdits »), une fonction qui n’existe pas, ou sort de ton champ d’action. L’application affiche alors elle-même l’explication.',
  parametres: schema({
    outil: texte('Nom exact de l’outil interdit, ou « aucun » si la demande concerne l’application mais qu’aucun outil ne correspond, ou « hors_champ » si elle ne concerne pas la gestion des frais médicaux de la CEM.'),
    demande: texte('Ce que l’utilisateur voulait faire, en quelques mots, sans donnée personnelle.'),
  }),
};
