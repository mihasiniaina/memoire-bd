/** Page d'accueil du front, qui affiche les échecs de connexion. */
export const PAGE_CONNEXION_FRONTEND = '/connexion';

/**
 * Marqueur ajouté à la page de retour après une connexion réussie. Le front
 * (features/auth/presentation/routes.ts) le lit, affiche « Connexion
 * réussie » puis le retire de l'adresse. Il n'accorde aucun droit : la
 * session reste vérifiée par le cookie.
 */
export const PARAMETRE_CONNEXION = 'connexion';
/** Valeur du marqueur {@link PARAMETRE_CONNEXION} après une connexion réussie. */
export const VALEUR_CONNEXION_REUSSIE = 'reussie';

/**
 * Adresse du front après une connexion réussie : la page demandée
 * (`retour`, chemin interne déjà validé) avec le marqueur de succès, sans
 * perdre ses propres paramètres ni son ancre.
 */
export function construireUrlApresConnexion(
  baseFrontend: string,
  retour = '/',
): string {
  // Base fictive : `retour` est un chemin relatif à l'application.
  const url = new URL(retour, 'http://front.invalid');
  url.searchParams.set(PARAMETRE_CONNEXION, VALEUR_CONNEXION_REUSSIE);
  return `${baseFrontend}${url.pathname}${url.search}${url.hash}`;
}
