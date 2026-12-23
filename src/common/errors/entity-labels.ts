/**
 * Noms français des entités et des références, pour les messages d'erreur de base
 * renvoyés à l'utilisateur (D18, A5).
 *
 * L'entité vient du nom de la classe du repository (« LocationRepository » → « Location »),
 * ou du nom passé explicitement à une erreur.
 */
const ENTITES: Record<string, { article: string; nom: string }> = {
  Agent: { article: "l’", nom: 'agent' },
  AgentCategory: { article: 'la ', nom: 'catégorie d’agent' },
  FamilleAgent: { article: 'le ', nom: 'membre de la famille' },
  Conjoint: { article: 'le ', nom: 'conjoint' },
  Enfant: { article: "l’", nom: 'enfant' },
  Attestation: { article: 'la ', nom: 'prise en charge' },
  Beneficiary: { article: 'le ', nom: 'bénéficiaire' },
  Location: { article: 'le ', nom: 'lieu' },
  Agence: { article: "l’", nom: 'agence' },
  Direction: { article: 'la ', nom: 'direction' },
  Service: { article: 'le ', nom: 'service' },
  StructureOrganisationnelle: { article: 'la ', nom: 'structure' },
  Personne: { article: 'la ', nom: 'personne' },
  Person: { article: 'la ', nom: 'personne' },
  Provider: { article: 'le ', nom: 'prestataire' },
  Prestation: { article: 'la ', nom: 'prestation' },
  ProviderCategory: { article: 'la ', nom: 'catégorie de prestataire' },
};

/** « le lieu », « l’agent »… ; à défaut « l’enregistrement ». */
export function libelleEntite(entity: string): string {
  const e = ENTITES[entity];
  return e ? `${e.article}${e.nom}` : 'l’enregistrement';
}

/** Première lettre en majuscule. */
export function majuscule(texte: string): string {
  return texte.charAt(0).toUpperCase() + texte.slice(1);
}

/** Colonnes de clé étrangère → ce qu'elles désignent. Les plus longues d'abord. */
const REFERENCES: [string, string][] = [
  ['structure_orga_id', 'la structure (agence ou service)'],
  ['agent_matricule', 'l’agent'],
  ['beneficiaire_id', 'le bénéficiaire'],
  ['prestataire_id', 'le prestataire'],
  ['prestation_id', 'la prestation'],
  ['motif_refus_id', 'le motif de refus'],
  ['code_direction', 'la direction'],
  ['code_service', 'le service'],
  ['code_agence', 'l’agence'],
  ['categorie_id', 'la catégorie'],
  ['created_by', 'l’utilisateur'],
  ['updated_by', 'l’utilisateur'],
  ['lieu_id', 'le lieu'],
];

/**
 * Ce que désigne une clé étrangère, d'après le nom de sa contrainte
 * (`<table>_<colonne>_fkey`) ou le nom de colonne ; `undefined` si inconnu.
 */
export function libelleReference(champ?: string): string | undefined {
  if (!champ) return undefined;
  const nom = champ.replace(/_fkey$/, '');
  return REFERENCES.find(([colonne]) => nom === colonne || nom.endsWith(`_${colonne}`))?.[1];
}
