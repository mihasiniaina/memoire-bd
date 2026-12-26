/** Ce que l'écran affiche avec ses propres boutons. Seule cette référence est gardée : la page relit l'état actuel. */
export type DocumentAffiche =
  | { type: 'attestation'; attestation: number }
  | { type: 'journal'; du: string; au: string };

const estDocument = (valeur: unknown): valeur is DocumentAffiche =>
  valeur !== null && typeof valeur === 'object' && 'type' in valeur && (valeur.type === 'attestation' || valeur.type === 'journal');

/** Document gardé dans la colonne `complement` d'un message, qui contient sinon une demande à compléter. */
export const lireDocument = (brut: unknown): DocumentAffiche | null => (estDocument(brut) ? brut : null);

/** Trace relue par le modèle aux questions suivantes. */
export const texteDocument = (document: DocumentAffiche): string =>
  document.type === 'attestation'
    ? `Fiche de l’attestation ${document.attestation} affichée, avec ses boutons.`
    : `Journal de ${document.du} à ${document.au} affiché, avec son bouton de téléchargement.`;
