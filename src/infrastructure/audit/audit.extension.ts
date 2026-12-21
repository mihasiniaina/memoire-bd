import { Prisma, type PrismaClient } from '../../generated/prisma/client.js';

type Donnees = Record<string, unknown>;

const CHAMPS_AUDIT = ['createdBy', 'updatedBy'] as const;

/** Champs scalaires de chaque modèle, pour distinguer les entrées checked/unchecked. */
const scalairesParModele = new Map<string, Set<string>>(
  Object.values(Prisma.ModelName).flatMap((modele) => {
    const champs = (Prisma as unknown as Record<string, unknown>)[
      `${modele}ScalarFieldEnum`
    ] as Record<string, string> | undefined;
    return champs === undefined ? [] : [[modele, new Set(Object.values(champs))]];
  }),
);

/** Modèles audités : ceux qui portent `createdBy` et `updatedBy`. */
export const MODELES_AUDITES = new Set(
  [...scalairesParModele]
    .filter(([, champs]) => CHAMPS_AUDIT.every((c) => champs.has(c)))
    .map(([modele]) => modele),
);

/**
 * Prisma refuse de mélanger clés étrangères scalaires et relations dans une
 * même entrée : en mode « checked » (une relation est présente), l'acteur est
 * relié par `connect` plutôt que par sa colonne.
 */
function estChecked(modele: string, donnees: Donnees): boolean {
  const scalaires = scalairesParModele.get(modele)!;
  return Object.keys(donnees).some((cle) => !scalaires.has(cle));
}

/**
 * Ajoute les champs d'audit à des données d'écriture (objet ou tableau), par colonne
 * ou par `connect` selon le mode de l'entrée Prisma.
 *
 * @param modele - Modèle Prisma écrit.
 * @param donnees - Données de l'écriture.
 * @param champs - Champs d'audit à renseigner.
 * @param acteur - Identifiant de l'utilisateur courant.
 * @param forcerScalaire - Utilise toujours les colonnes (cas `createMany`).
 */
function marquer(
  modele: string,
  donnees: unknown,
  champs: readonly (typeof CHAMPS_AUDIT)[number][],
  acteur: number,
  forcerScalaire = false,
): unknown {
  if (donnees === null || typeof donnees !== 'object') return donnees;
  const resultat: Donnees = { ...(donnees as Donnees) };
  const checked = !forcerScalaire && estChecked(modele, resultat);
  for (const champ of champs) {
    const relation = `${champ}User`;
    // Une valeur explicite de l'appelant prime sur le contexte.
    if (champ in resultat || relation in resultat) continue;
    if (checked) {
      resultat[relation] = { connect: { id: acteur } };
    } else {
      resultat[champ] = acteur;
    }
  }
  return resultat;
}

const CREATION = ['createdBy', 'updatedBy'] as const;
const MODIFICATION = ['updatedBy'] as const;

/**
 * Alimente `createdBy` / `updatedBy` des modèles audités avec l'acteur de la
 * requête pour les écritures racines. Sans acteur (seed, batch, connexion),
 * la requête est inchangée et le défaut SQL (`SYSTEME`) s'applique.
 * Les écritures imbriquées sont à marquer par l'appelant (AuditContextService).
 */
export function createAuditExtension<T extends PrismaClient>(
  base: T,
  acteurCourant: () => number | undefined,
): T {
  return base.$extends({
    name: 'audit',
    query: {
      $allModels: {
        /** Renseigne `createdBy` et `updatedBy` sur les écritures des modèles audités, si un acteur est connu. */
        async $allOperations({ model, operation, args, query }) {
          const acteur = acteurCourant();
          if (acteur === undefined || !MODELES_AUDITES.has(model)) {
            return query(args);
          }
          const a = args as Donnees;
          switch (operation) {
            case 'create':
              a.data = marquer(model, a.data, CREATION, acteur);
              break;
            case 'createMany':
            case 'createManyAndReturn':
              a.data = Array.isArray(a.data)
                ? a.data.map((d) => marquer(model, d, CREATION, acteur, true))
                : marquer(model, a.data, CREATION, acteur, true);
              break;
            case 'update':
              a.data = marquer(model, a.data, MODIFICATION, acteur);
              break;
            case 'updateMany':
            case 'updateManyAndReturn':
              a.data = marquer(model, a.data, MODIFICATION, acteur, true);
              break;
            case 'upsert':
              a.create = marquer(model, a.create, CREATION, acteur);
              a.update = marquer(model, a.update, MODIFICATION, acteur);
              break;
          }
          return query(a as typeof args);
        },
      },
    },
  }) as unknown as T;
}
