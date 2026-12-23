import { Logger } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

const logger = new Logger('RequetesLentes');

/**
 * Journalise les requêtes plus longues que `seuilMs` (D12, PR3) : méthode, route,
 * statut et durée. Les lenteurs signalées par les tests (fiche agent 620 ms,
 * création de prestataire 1 s) ne se reproduisent pas au niveau des cas d'usage
 * (5 à 10 ms) ; ce journal montre où le temps passe dans l'application réelle.
 *
 * @param seuilMs - Durée à partir de laquelle une requête est signalée ; 0 désactive.
 */
export function journaliserRequetesLentes(seuilMs: number) {
  return (requete: Request, reponse: Response, suivant: NextFunction): void => {
    if (seuilMs <= 0) return suivant();
    const debut = performance.now();
    reponse.on('finish', () => {
      const duree = Math.round(performance.now() - debut);
      if (duree < seuilMs) return;
      // La route déclarée (`/agents/:matricule`) plutôt que l'URL, qui contient des identifiants.
      const route = (requete.route as { path?: string } | undefined)?.path;
      logger.warn(
        `${requete.method} ${requete.baseUrl}${route ?? requete.path} → ${reponse.statusCode} en ${duree} ms`,
      );
    });
    suivant();
  };
}
