import { Injectable } from '@nestjs/common';
import { HandlePrismaErrors } from '../../../common/decorators/handle-prisma-errors.decorator.js';
import type { DbClient } from '../../../infrastructure/prisma/db-client.type.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { cleTexte } from '../../../common/utils/cle-texte.js';
import type { MotifRefus } from '../types/attestation.types.js';

/** Motifs de refus : saisie libre, une seule formulation par motif. */
@Injectable()
@HandlePrismaErrors()
export class MotifRefusRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Renvoie l'identifiant du motif de même clé, ou crée ce motif. Une seule
   * requête : deux refus simultanés obtiennent le même motif.
   */
  async trouverOuCreer(libelle: string, tx: DbClient): Promise<number> {
    const [{ id }] = await tx.$queryRaw<{ id: number }[]>`
      INSERT INTO "pec"."motifs_refus" ("libelle", "cle")
      VALUES (${libelle}, ${cleTexte(libelle)})
      ON CONFLICT ("cle") DO UPDATE SET "cle" = excluded."cle"
      RETURNING "id"`;
    return id;
  }

  /** Liste les motifs, les plus utilisés d'abord. */
  async lister(): Promise<MotifRefus[]> {
    const motifs = await this.prisma.motifRefus.findMany({
      select: { id: true, libelle: true, _count: { select: { attestations: true } } },
      orderBy: [{ attestations: { _count: 'desc' } }, { libelle: 'asc' }],
    });
    return motifs.map(({ id, libelle, _count }) => ({
      id,
      libelle,
      utilisations: _count.attestations,
    }));
  }
}
