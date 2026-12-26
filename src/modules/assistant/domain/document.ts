/** Ce que l'écran affiche avec ses propres boutons. Seule cette référence est gardée : la page relit l'état actuel. */
export type DocumentAffiche =
  | { type: 'attestation'; attestation: number }
  | { type: 'prestataire'; prestataire: number }
  | { type: 'agent'; agent: number }
  | { type: 'journal'; du: string; au: string };

export const TYPES_DOCUMENT = ['attestation', 'prestataire', 'agent', 'journal'] as const satisfies readonly DocumentAffiche['type'][];

const estDocument = (valeur: unknown): valeur is DocumentAffiche =>
  valeur !== null && typeof valeur === 'object' && 'type' in valeur && TYPES_DOCUMENT.some((type) => type === valeur.type);

/** Document gardé dans la colonne `complement` d'un message, qui contient sinon une demande à compléter. */
export const lireDocument = (brut: unknown): DocumentAffiche | null => (estDocument(brut) ? brut : null);

/** Trace relue par le modèle aux questions suivantes. */
export function texteDocument(document: DocumentAffiche): string {
  switch (document.type) {
    case 'attestation':
      return `Fiche de l’attestation ${document.attestation} affichée, avec ses boutons.`;
    case 'prestataire':
      return `Fiche du prestataire (identifiant ${document.prestataire}) affichée, avec sa convention.`;
    case 'agent':
      return `Fiche de l’agent (matricule ${document.agent}) affichée, avec sa famille et les cartes.`;
    case 'journal':
      return `Journal de ${document.du} à ${document.au} affiché, avec son bouton de téléchargement.`;
  }
}
