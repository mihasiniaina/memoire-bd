import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../infrastructure/prisma/prisma.service.js';
import type { ActionLisibleDto, JournalPageDto, PeriodeLisibleDto } from './dtos/journal.dto.js';
import {
  referencesNecessaires,
  regrouper,
  type EntreeJournal,
} from './presentation/journal-formatter.js';
import { FUSEAU_HORAIRE, REFERENCES } from './presentation/journal-libelles.js';

/** Décalage fixe de Madagascar (UTC+3, sans heure d'été). */
const DECALAGE = '+03:00';
/** Période maximale consultable en une fois. */
export const MOIS_MAXIMUM = 12;
/** Nombre maximal d'actions dans un export PDF. */
export const ACTIONS_MAXIMUM_PDF = 2000;

/** Bornes d'une période (début inclus, fin exclue) et son libellé lisible. */
export interface Periode {
  debut: Date;
  fin: Date;
  lisible: PeriodeLisibleDto;
}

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
    const [anneeDu, moisDu] = du.split('-').map(Number);
    const [anneeAu, moisAu] = au.split('-').map(Number);
    const ecart = (anneeAu - anneeDu) * 12 + (moisAu - moisDu);
    if (ecart < 0) {
      throw new BadRequestException('Le mois de fin doit suivre le mois de début.');
    }
    if (ecart >= MOIS_MAXIMUM) {
      throw new BadRequestException(
        `La période est limitée à ${MOIS_MAXIMUM} mois.`,
      );
    }
    const suivant = moisAu === 12 ? `${anneeAu + 1}-01` : `${anneeAu}-${String(moisAu + 1).padStart(2, '0')}`;
    const nomMois = (mois: string) =>
      new Date(`${mois}-15T12:00:00Z`).toLocaleDateString('fr-FR', {
        month: 'long',
        year: 'numeric',
        timeZone: FUSEAU_HORAIRE,
      });
    return {
      debut: new Date(`${du}-01T00:00:00${DECALAGE}`),
      fin: new Date(`${suivant}-01T00:00:00${DECALAGE}`),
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
