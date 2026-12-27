import { Injectable } from '@nestjs/common';
import { dateAujourdhuiAntananarivo } from '../../../common/date.util.js';
import type { PeriodeMois } from '../../../common/utils/periode-mois.js';
import { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import type {
  BeneficiaireStatistiqueDto,
  DetailBeneficiaireDto,
  PrestataireStatistiqueDto,
  StatistiquesAttestationsDto,
} from '../dtos/statistiques.dto.js';

/** Statistiques générales, avant l'avis porté sur chaque prestataire. */
export type StatistiquesBrutes = Omit<StatistiquesAttestationsDto, 'prestataires'> & {
  prestataires: (Omit<PrestataireStatistiqueDto, 'avis'> & { recent: boolean })[];
};

/** Type d'un bénéficiaire, d'après la seule fiche que porte la personne. */
const TYPE = Prisma.sql`CASE
  WHEN EXISTS (SELECT 1 FROM personnel.agents x WHERE x.id = b.id) THEN 'AGENT'
  WHEN EXISTS (SELECT 1 FROM personnel.conjoints x WHERE x.id = b.id) THEN 'CONJOINT'
  ELSE 'ENFANT' END`;

const COMPTES = Prisma.sql`'demandees', count(a.id), 'utilisees', count(a.dt_utilisation),
  'refusees', count(*) FILTER (WHERE a.statut = 'refusee')`;

/**
 * Attestations actives (ni supprimées, ni en attente de suppression) créées dans la
 * période. `created_at` est en UTC sans fuseau ; `jour` et `mois` sont ceux d'Antananarivo.
 * Une prestation supprimée ou en attente de suppression est masquée : ses attestations restent
 * comptées, comme celles sans prestation.
 */
const attestations = ({ debut, fin }: PeriodeMois) => {
  const utc = (date: Date) => date.toISOString().slice(0, 19);
  return Prisma.sql`a AS MATERIALIZED (
    SELECT t.id, t.beneficiaire_id, t.prestataire_id, n.id AS prestation_id, t.statut, t.motif_refus_id,
           t.dt_expiration, t.dt_utilisation, (t.created_at + interval '3 hours')::date AS jour,
           to_char(t.created_at + interval '3 hours', 'YYYY-MM') AS mois,
           t.dt_utilisation > t.dt_expiration AS en_retard
      FROM pec.attestations t
      LEFT JOIN pec.prestations n ON n.id = t.prestation_id AND n."suppressionStatut" IS NULL
     WHERE t."suppressionStatut" IS NULL
       AND t.created_at >= ${utc(debut)}::timestamp AND t.created_at < ${utc(fin)}::timestamp)`;
};

/** Calcul des statistiques, fait par la base : une seule requête par réponse, donc des chiffres pris au même instant. */
@Injectable()
export class StatistiquesRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Statistiques générales ; `aujourdhui` (AAAA-MM-JJ) sépare les attestations valables des périmées. */
  async attestations(
    periode: PeriodeMois,
    aujourdhui = dateAujourdhuiAntananarivo(),
  ): Promise<StatistiquesBrutes> {
    const [{ resultat }] = await this.prisma.$queryRaw<{ resultat: StatistiquesBrutes }[]>`
      WITH ${attestations(periode)},
      prestataire AS (
        SELECT p.id, p.nom, p.lieu_id, l.nom AS ville,
               p.dt_debut_convention > ${aujourdhui}::date - interval '3 months' AS recent
          FROM pec.prestataires p JOIN pec.lieux l ON l.id = p.lieu_id
         WHERE p."suppressionStatut" IS NULL
      ), couverture AS (
        SELECT pp.prestataire_id, pp.prestation_id, n.nom,
               count(*) OVER (PARTITION BY p.lieu_id, pp.prestation_id) = 1 AS seul
          FROM pec.prestataire_prestations pp
          JOIN prestataire p ON p.id = pp.prestataire_id
          JOIN pec.prestations n ON n.id = pp.prestation_id AND n."suppressionStatut" IS NULL
      ), paire AS (
        SELECT prestataire_id, prestation_id FROM couverture
        UNION SELECT prestataire_id, prestation_id FROM a
      ), detail AS (
        SELECT q.prestataire_id, jsonb_agg(q.ligne ORDER BY q.prestation_id) AS lignes
          FROM (SELECT c.prestataire_id, c.prestation_id,
                       jsonb_build_object('id', c.prestation_id, 'personnes', count(DISTINCT a.beneficiaire_id), ${COMPTES}) AS ligne
                  FROM paire c
                  LEFT JOIN a ON a.prestataire_id = c.prestataire_id
                             AND a.prestation_id IS NOT DISTINCT FROM c.prestation_id
                 GROUP BY c.prestataire_id, c.prestation_id) q
         GROUP BY q.prestataire_id
      )
      SELECT jsonb_build_object(
        'synthese', (
          SELECT jsonb_build_object(${COMPTES},
                   'enAttente', count(*) FILTER (WHERE a.statut = 'en_attente'),
                   'validees', count(*) FILTER (WHERE a.statut = 'validee'),
                   'enRetard', count(*) FILTER (WHERE a.en_retard),
                   'perimees', count(*) FILTER (WHERE a.dt_utilisation IS NULL AND a.dt_expiration < ${aujourdhui}::date),
                   'personnes', count(DISTINCT a.beneficiaire_id),
                   'beneficiaires', (SELECT count(*) FROM pec.beneficiaires b WHERE b."suppressionStatut" IS NULL))
            FROM a),
        'mois', (
          SELECT jsonb_agg(q.ligne ORDER BY q.mois)
            FROM (SELECT m.mois, jsonb_build_object('mois', m.mois, 'demandees', count(a.id),
                           'personnes', count(DISTINCT a.beneficiaire_id)) AS ligne
                    FROM unnest(${periode.mois}::text[]) AS m(mois) LEFT JOIN a ON a.mois = m.mois
                   GROUP BY m.mois) q),
        'prestations', (
          SELECT coalesce(jsonb_agg(q.ligne ORDER BY q.id IS NULL, q.nombre DESC, q.nom), '[]')
            FROM (SELECT n.id, n.nom, count(*) AS nombre,
                         jsonb_build_object('id', n.id, 'nom', n.nom, ${COMPTES},
                           'enRetard', count(*) FILTER (WHERE a.en_retard)) AS ligne
                    FROM a LEFT JOIN pec.prestations n ON n.id = a.prestation_id
                   GROUP BY n.id, n.nom) q),
        'motifsRefus', (
          SELECT coalesce(jsonb_agg(jsonb_build_object('libelle', q.libelle, 'nombre', q.nombre)
                                    ORDER BY q.libelle IS NULL, q.nombre DESC, q.libelle), '[]')
            FROM (SELECT m.libelle, count(*) AS nombre
                    FROM a LEFT JOIN pec.motifs_refus m ON m.id = a.motif_refus_id
                   WHERE a.statut = 'refusee' GROUP BY m.id, m.libelle) q),
        'prestataires', (
          SELECT coalesce(jsonb_agg(q.ligne ORDER BY q.utilisees DESC, q.nom), '[]')
            FROM (SELECT p.nom, count(a.dt_utilisation) AS utilisees,
                         jsonb_build_object('id', p.id, 'nom', p.nom, 'ville', p.ville, 'recent', p.recent,
                           ${COMPTES}, 'personnes', count(DISTINCT a.beneficiaire_id),
                           'seulPour', (SELECT coalesce(jsonb_agg(c.nom ORDER BY c.nom), '[]')
                                          FROM couverture c WHERE c.prestataire_id = p.id AND c.seul),
                           'prestations', coalesce(d.lignes, '[]')) AS ligne
                    FROM prestataire p
                    LEFT JOIN a ON a.prestataire_id = p.id
                    LEFT JOIN detail d ON d.prestataire_id = p.id
                   GROUP BY p.id, p.nom, p.ville, p.recent, d.lignes) q)
      ) AS resultat`;
    return resultat;
  }

  /** Récapitulatif de chaque bénéficiaire actif, par nom, même sans demande. */
  async beneficiaires(periode: PeriodeMois): Promise<BeneficiaireStatistiqueDto[]> {
    const [{ resultat }] = await this.prisma.$queryRaw<{ resultat: BeneficiaireStatistiqueDto[] }[]>`
      WITH ${attestations(periode)},
      favorite AS (
        SELECT DISTINCT ON (a.beneficiaire_id) a.beneficiaire_id, n.nom
          FROM a JOIN pec.prestations n ON n.id = a.prestation_id
         GROUP BY a.beneficiaire_id, n.nom
         ORDER BY a.beneficiaire_id, count(*) DESC, n.nom
      )
      SELECT coalesce(jsonb_agg(q.ligne ORDER BY q.nom, q.prenom, q.idp), '[]') AS resultat
        FROM (SELECT p.nom, p.prenom, b.idp,
                     jsonb_build_object('idp', b.idp, 'nom', p.nom, 'prenom', p.prenom, 'type', ${TYPE}, ${COMPTES},
                       'prestation', f.nom, 'derniereDemande', max(a.jour)) AS ligne
                FROM pec.beneficiaires b
                JOIN identifiant.personnes p ON p.id = b.id
                LEFT JOIN a ON a.beneficiaire_id = b.idp
                LEFT JOIN favorite f ON f.beneficiaire_id = b.idp
               WHERE b."suppressionStatut" IS NULL
               GROUP BY b.id, b.idp, p.nom, p.prenom, f.nom) q`;
    return resultat;
  }

  /** Prestations d'un bénéficiaire et chez qui, la plus demandée d'abord ; `null` s'il n'existe pas. */
  async beneficiaire(idp: string, periode: PeriodeMois): Promise<DetailBeneficiaireDto | null> {
    const lignes = await this.prisma.$queryRaw<{ resultat: DetailBeneficiaireDto }[]>`
      WITH ${attestations(periode)}
      SELECT jsonb_build_object('idp', b.idp, 'nom', p.nom, 'prenom', p.prenom, 'type', ${TYPE}, 'lignes', (
               SELECT coalesce(jsonb_agg(q.ligne ORDER BY q.prestation IS NULL, q.total DESC, q.prestation,
                                         q.nombre DESC, q.dernier DESC, q.prestataire), '[]')
                 FROM (SELECT n.nom AS prestation, r.nom AS prestataire, count(*) AS nombre, max(a.jour) AS dernier,
                              sum(count(*)) OVER (PARTITION BY n.id) AS total,
                              jsonb_build_object('prestation', n.nom, 'prestataireId', r.id, 'prestataire', r.nom, 'ville', l.nom,
                                ${COMPTES}, 'derniereDemande', max(a.jour)) AS ligne
                         FROM a
                         JOIN pec.prestataires r ON r.id = a.prestataire_id
                         JOIN pec.lieux l ON l.id = r.lieu_id
                         LEFT JOIN pec.prestations n ON n.id = a.prestation_id
                        WHERE a.beneficiaire_id = b.idp
                        GROUP BY n.id, n.nom, r.id, r.nom, l.nom) q)) AS resultat
        FROM pec.beneficiaires b
        JOIN identifiant.personnes p ON p.id = b.id
       WHERE b.idp = ${idp} AND b."suppressionStatut" IS NULL`;
    return lignes[0]?.resultat ?? null;
  }
}
