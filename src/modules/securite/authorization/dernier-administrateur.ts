import { ConflictException } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client.js';
import { StatutInvitation } from '../../../generated/prisma/enums.js';
import { ROLE_ADMIN } from '../permissions/permission-catalog.js';

/**
 * Administrateur réellement capable d'agir : compte actif, rôle système reçu
 * directement ou par un groupe actif, et personne déjà connectée. Un invité qui
 * n'a jamais accepté ne compte pas ; un compte créé sans invitation (seed) compte.
 */
const ADMINISTRATEUR_EFFECTIF: Prisma.UtilisateurWhereInput = {
  actif: true,
  AND: [
    {
      OR: [
        { roles: { some: { role: { code: ROLE_ADMIN.code, actif: true } } } },
        {
          groupes: {
            some: {
              groupe: {
                actif: true,
                roles: { some: { role: { code: ROLE_ADMIN.code, actif: true } } },
              },
            },
          },
        },
      ],
    },
    {
      OR: [
        { invitationsRecues: { none: {} } },
        { invitationsRecues: { some: { statut: StatutInvitation.ACCEPTEE } } },
        { sessions: { some: {} } },
      ],
    },
  ],
};

const existeAdministrateur = async (tx: Prisma.TransactionClient) =>
  (await tx.utilisateur.count({ where: ADMINISTRATEUR_EFFECTIF })) > 0;

/**
 * Exécute une action qui peut retirer des droits et la refuse si elle fait
 * disparaître le dernier administrateur. La ligne du rôle est verrouillée d'abord :
 * deux retraits simultanés passent l'un après l'autre.
 *
 * Si aucun administrateur n'existait déjà, l'action n'est pas bloquée.
 *
 * @param tx - Transaction de l'action, annulée en cas de refus.
 * @throws ConflictException si plus aucun administrateur ne reste.
 */
export async function preserverAdministrateur<T>(
  tx: Prisma.TransactionClient,
  action: () => Promise<T>,
): Promise<T> {
  await tx.$queryRaw`SELECT 1 FROM "securite"."roles" WHERE "code" = ${ROLE_ADMIN.code} FOR NO KEY UPDATE`;
  const avant = await existeAdministrateur(tx);
  const resultat = await action();
  if (avant && !(await existeAdministrateur(tx))) {
    throw new ConflictException(
      'Action impossible : l’application n’aurait plus aucun administrateur actif. Donnez d’abord le rôle Administrateur à une autre personne qui s’est déjà connectée.',
    );
  }
  return resultat;
}
