import { BadRequestException, Injectable } from '@nestjs/common';
import { periodeMois } from '../../common/utils/periode-mois.js';
import type { OperationJournal } from '../../generated/prisma/enums.js';
import { PrismaService } from '../../infrastructure/prisma/prisma.service.js';
import type { ActionLisibleDto, JournalPageDto, PeriodeLisibleDto } from './dtos/journal.dto.js';
import {
  referencesNecessaires,
  regrouper,
  type EntreeJournal,
} from './presentation/journal-formatter.js';
import { FUSEAU_HORAIRE, OPERATIONS, REFERENCES, TABLES } from './presentation/journal-libelles.js';

/** Nombre maximal d'actions dans un export PDF. */
export const ACTIONS_MAXIMUM_PDF = 2000;

/** Bornes d'une période (début inclus, fin exclue) et son libellé lisible. */
export interface Periode {
  debut: Date;
  fin: Date;
  lisible: PeriodeLisibleDto;
}

interface LigneResume {
  utilisateur: string;
  actionMetier: string | null;
  operation: OperationJournal;
  cible: string;
  jour: string;
  nombre: number;
}

export interface Compte {
  libelle: string;
  nombre: number;
}

export interface ResumeJournal {
  periode: string;
  total: number;
  parUtilisateur: Compte[];
  parAction: Compte[];
  parJour: Compte[];
}

/** Libellé métier, ou « Création : Agent » comme dans la liste. */
const nomAction = ({ actionMetier, operation, cible }: LigneResume): string => {
  if (actionMetier) return actionMetier;
  const table = TABLES[cible];
  return `${table?.operations?.[operation] ?? OPERATIONS[operation]} : ${table?.libelle ?? cible}`;
};

/** Lecture du journal des actions, regroupé par transaction et traduit en langage métier. */
@Injectable()
export class JournalService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Du premier jour de `du` (inclus) au premier jour suivant `au` (exclu).
   *
   * @param du - Mois de début, au format `AAAA-MM`.
   * @param au - Mois de fin, au format `AAAA-MM`.
   * @throws BadRequestException si la fin précède le début ou si la période dépasse 12 mois.
   */
  periode(du: string, au: string): Periode {
    const { debut, fin } = periodeMois(du, au);
    const nomMois = (mois: string) =>
      new Date(`${mois}-15T12:00:00Z`).toLocaleDateString('fr-FR', {
        month: 'long',
        year: 'numeric',
        timeZone: FUSEAU_HORAIRE,
      });
    return {
      debut,
      fin,
      lisible: {
        du,
        au,
        libelle: du === au ? `de ${nomMois(du)}` : `de ${nomMois(du)} à ${nomMois(au)}`,
      },
    };
  }

  /**
   * Renvoie une page d'actions de la période, des plus récentes aux plus anciennes.
   *
   * @param du - Mois de début (`AAAA-MM`).
   * @param au - Mois de fin (`AAAA-MM`).
   * @param page - Numéro de page, à partir de 1.
   * @param taille - Nombre d'actions par page.
   * @throws BadRequestException si la période est invalide.
   */
  async lister(du: string, au: string, page: number, taille: number): Promise<JournalPageDto> {
    const periode = this.periode(du, au);
    const total = await this.compterActions(periode);
    const transactions = await this.transactions(periode, (page - 1) * taille, taille);
    return {
      periode: periode.lisible,
      total,
      page,
      taille,
      actions: await this.actions(transactions),
    };
  }

  /** Toutes les actions de la période, pour l'export PDF. */
  async exporter(du: string, au: string): Promise<{ periode: PeriodeLisibleDto; actions: ActionLisibleDto[] }> {
    const periode = this.periode(du, au);
    const total = await this.compterActions(periode);
    if (total > ACTIONS_MAXIMUM_PDF) {
      throw new BadRequestException(
        `La période contient ${total} actions (maximum ${ACTIONS_MAXIMUM_PDF} par PDF) : réduisez-la.`,
      );
    }
    const transactions = await this.transactions(periode, 0, total);
    return { periode: periode.lisible, actions: await this.actions(transactions) };
  }

  /**
   * Nombre d'actions par utilisateur, par type et par jour. Une action = une
   * transaction, nommée comme dans la liste.
   */
  async resumer(du: string, au: string): Promise<ResumeJournal> {
    const { debut, fin, lisible } = this.periode(du, au);
    const lignes = await this.prisma.$queryRaw<LigneResume[]>`
      WITH action AS (
        SELECT DISTINCT ON (transaction_id) date_action, utilisateur_id, action_metier,
               operation::text AS operation, schema_cible || '.' || table_cible AS cible
          FROM journalisation.journal_actions
         WHERE date_action >= ${debut} AND date_action < ${fin}
         ORDER BY transaction_id, id
      )
      SELECT u.nom AS utilisateur, a.action_metier AS "actionMetier", a.operation, a.cible,
             to_char(a.date_action AT TIME ZONE 'Indian/Antananarivo', 'YYYY-MM-DD') AS jour,
             count(*)::int AS nombre
        FROM action a JOIN utilisateur.utilisateur u ON u.id = a.utilisateur_id
       GROUP BY 1, 2, 3, 4, 5`;
    const compter = (cle: (ligne: LigneResume) => string) => {
      const comptes = new Map<string, number>();
      for (const ligne of lignes) comptes.set(cle(ligne), (comptes.get(cle(ligne)) ?? 0) + ligne.nombre);
      return [...comptes].map(([libelle, nombre]) => ({ libelle, nombre }));
    };
    const parNombre = (a: Compte, b: Compte) => b.nombre - a.nombre || a.libelle.localeCompare(b.libelle, 'fr');
    return {
      periode: lisible.libelle,
      total: lignes.reduce((somme, { nombre }) => somme + nombre, 0),
      parUtilisateur: compter(({ utilisateur }) => utilisateur).sort(parNombre),
      parAction: compter(nomAction).sort(parNombre),
      parJour: compter(({ jour }) => jour).sort((a, b) => a.libelle.localeCompare(b.libelle)),
    };
  }

  /** Compte les transactions distinctes de la période. */
  private async compterActions({ debut, fin }: Periode): Promise<number> {
    const [{ total }] = await this.prisma.$queryRaw<{ total: number }[]>`
      SELECT count(DISTINCT transaction_id)::int AS total
        FROM journalisation.journal_actions
       WHERE date_action >= ${debut} AND date_action < ${fin}`;
    return total;
  }

  /** Transactions de la période, de la plus récente à la plus ancienne. */
  private async transactions({ debut, fin }: Periode, saut: number, nombre: number): Promise<bigint[]> {
    if (nombre === 0) return [];
    const groupes = await this.prisma.journalAction.groupBy({
      by: ['transactionId'],
      where: { dateAction: { gte: debut, lt: fin } },
      _min: { dateAction: true },
      orderBy: { _min: { dateAction: 'desc' } },
      skip: saut,
      take: nombre,
    });
    return groupes.map((g) => g.transactionId);
  }

  /** Charge les lignes des transactions, les remet dans l'ordre des transactions et les regroupe en actions lisibles. */
  private async actions(transactions: bigint[]): Promise<ActionLisibleDto[]> {
    if (transactions.length === 0) return [];
    const lignes = await this.prisma.journalAction.findMany({
      where: { transactionId: { in: transactions } },
      include: { utilisateur: { select: { nom: true } } },
      orderBy: { id: 'asc' },
    });
    const ordre = new Map(transactions.map((t, i) => [t.toString(), i]));
    const entrees: EntreeJournal[] = lignes
      .map((l) => ({
        dateAction: l.dateAction,
        schemaCible: l.schemaCible,
        tableCible: l.tableCible,
        operation: l.operation,
        actionMetier: l.actionMetier,
        anciennesValeurs: l.anciennesValeurs,
        nouvellesValeurs: l.nouvellesValeurs,
        champsModifies: l.champsModifies,
        transactionId: l.transactionId,
        utilisateurNom: l.utilisateur.nom,
      }))
      .sort(
        (a, b) =>
          ordre.get(a.transactionId.toString())! - ordre.get(b.transactionId.toString())!,
      );
    return regrouper(entrees, await this.resoudre(entrees));
  }

  /** Résout les clés étrangères et désignations en libellés, une requête par référence. */
  private async resoudre(entrees: EntreeJournal[]): Promise<Map<string, Map<string, string>>> {
    const refs = new Map<string, Map<string, string>>();
    for (const [nom, cles] of referencesNecessaires(entrees)) {
      const sql = REFERENCES[nom];
      if (!sql) continue;
      const lignes = await this.prisma.$queryRawUnsafe<{ cle: string; libelle: string }[]>(
        sql,
        [...cles],
      );
      refs.set(nom, new Map(lignes.map((l) => [l.cle, l.libelle])));
    }
    return refs;
  }
}
