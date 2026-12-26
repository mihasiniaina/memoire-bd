import { schema, texte } from './outil.js';

export const HTML_MAX = 40_000;

/**
 * Élément interactif écrit par le modèle : formulaire, simulateur, tableau de bord, choix à cocher…
 * Le navigateur l'ouvre dans un cadre isolé, sans réseau ni session. Son seul contact avec
 * l'application est l'objet `assistant`, dont chaque appel repasse par les droits de l'utilisateur.
 */
export const CREER_ELEMENT = {
  nom: 'creer_element',
  description: `Crée un élément interactif et l'ouvre à côté de la conversation. À utiliser pour manipuler plusieurs données à la fois : liste à trier ou filtrer, comparaison, graphique, formulaire où un choix en change un autre. Pas pour une seule valeur manquante ni pour une action simple : l'application affiche déjà de quoi compléter et confirmer. Pour modifier l'élément ouvert, renvoie son HTML complet corrigé.

HTML : le contenu de <body> seulement, avec <style> et <script> si besoin. Aucune adresse externe : le réseau est coupé (graphiques en SVG ou en CSS). Le cadre mesure de 350 à 700 pixels de large : prévois le téléphone, où chaque ligne d'un tableau de plus de trois colonnes devient un bloc. Pas de alert, confirm, prompt, lien, link ni iframe. Pas d'attribut onclick ou semblable : addEventListener.
Styles déjà fournis : h1, h2, table, label, input, select, textarea, button ; classes « principal » (bouton rouge), « carte », « ligne » (éléments côte à côte), « discret » (texte gris), « erreur ». Couleurs de graphique : var(--serie-1), var(--serie-2), var(--serie-3), avec la valeur écrite à côté.

Dans <script type="module">, l'objet global assistant donne :
- await assistant.lire(outil, arguments) : résultat d'un outil de lecture permis, liste complète. Appelle d'abord cet outil toi-même pour connaître la forme du résultat. 30 lectures au plus : pas à chaque frappe.
- await assistant.preparer(outil, arguments) : affiche la carte d'une action permise ; l'utilisateur la confirme hors de l'élément. S'il manque une valeur, l'application la demande : ne la demande pas toi-même. Seulement après un clic, une à la fois.
- await assistant.repondre(texte) : envoie un message de l'utilisateur dans la conversation, par exemple son choix. Seulement après un clic.
- assistant.quandChange(fonction) : appelée quand une action a changé les données. Relis-les et garde le filtre de l'utilisateur. À prévoir dès que l'élément montre des données.
Les trois premières lèvent une Error avec un message français à afficher.

N'écris jamais un chiffre ou un nom de l'application en dur : lis-le avec assistant.lire. Insère les données avec textContent, jamais innerHTML. Ne demande jamais de mot de passe.`,
  parametres: schema({
    titre: texte('Titre court, affiché au-dessus de l’élément.'),
    html: texte('Contenu de <body>.'),
  }),
};
