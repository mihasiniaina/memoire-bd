/**
 * Graphe de la suppression logique : pour chaque modèle, sa clé, son libellé
 * et ses liens.
 *
 * - `regroupements` : tables d'héritage (personne, structure organisationnelle,
 *   famille d'un conjoint ou d'un enfant), toujours entraînées avec la ligne.
 * - `filles` : lignes métier dépendantes, entraînées seulement si la demande
 *   est faite « avec filles ». Sans cela, une fille non supprimée bloque la
 *   demande.
 * - `bloquants` : lignes qui ne peuvent pas exister sans celle-ci et ne sont jamais
 *   supprimées avec elle : tant qu'il en reste, la demande est refusée.
 * - `detachements` : références facultatives remises à NULL à l'approbation
 *   (ex. les agents d'un service supprimé restent, sans service).
 *
 * C'est l'unique description de la cascade : les modules n'ont plus à
 * construire leurs arbres eux-mêmes.
 */
export type ModeleSuppression =
  | 'personne'
  | 'agent'
  | 'familleAgent'
  | 'conjoint'
  | 'enfant'
  | 'beneficiaire'
  | 'attestation'
  | 'categorieAgent'
  | 'structureOrganisationnelle'
  | 'agence'
  | 'direction'
  | 'service'
  | 'prestataire'
  | 'prestation'
  | 'lieu'
  | 'categoriePrestataire';

/** Ligne Prisma chargée dynamiquement, quel que soit son modèle. */
export type Ligne = Record<string, any>;

/** Lien vers les lignes d'un autre modèle. */
export interface Lien {
  modele: ModeleSuppression;
  /** Filtre Prisma des lignes liées à `ligne`. */
  ou: (ligne: Ligne) => Record<string, unknown>;
}

/** Référence facultative remise à NULL lors de l'approbation. */
export interface Detachement {
  modele: ModeleSuppression;
  champ: string;
  valeur: (ligne: Ligne) => unknown;
}

/** Description d'un modèle dans le graphe de suppression. */
export interface DefinitionModele {
  /** Nom lisible du type, pour l'affichage des demandes. */
  type: string;
  cle: string;
  cleNumerique: boolean;
  /** Relations à charger pour construire le libellé. */
  include?: Record<string, unknown>;
  libelle: (ligne: Ligne) => string;
  regroupements?: Lien[];
  filles?: Lien[];
  /**
   * Les filles ne sont jamais entraînées : tant qu'il en reste une, la ligne ne
   * peut pas être supprimée, même « avec filles » (D21 : un lieu encore utilisé
   * par des prestataires).
   */
  fillesBloquantes?: {
    /** Action à faire avant de pouvoir supprimer, pour le message. */
    conseil: string;
  };
  /** Lignes à déplacer avant toute demande (ex. les agents d'une agence). */
  bloquants?: (Lien & {
    /** Action à faire avant de pouvoir supprimer, pour le message. */
    conseil: string;
  })[];
  detachements?: Detachement[];
  /** Fichiers stockés à effacer une fois la suppression approuvée. */
  fichiers?: (ligne: Ligne) => (string | null | undefined)[];
}

/** Nom et prénom d'une personne, ou une chaîne vide. */
const nomComplet = (personne?: Ligne | null): string =>
  personne ? `${personne.nom ?? ''} ${personne.prenom ?? ''}`.trim() : '';

const avecPersonne = { personne: true };
const membre = { familleAgent: { include: { personne: true } } };
/** Lien vers le bénéficiaire qui partage l'identifiant de la ligne. */
const beneficiaireDe = (ligne: Ligne): Lien => ({
  modele: 'beneficiaire',
  ou: () => ({ id: ligne.id }),
});

/**
 * Un agent actif a toujours une structure (`chk_agent_affectation`) : on ne peut
 * pas le détacher. Les agents déjà supprimés gardent leur référence.
 */
const agentsRattaches = (cle: string) => ({
  modele: 'agent' as const,
  ou: (ligne: Ligne) => ({ structureID: ligne[cle] }),
  conseil:
    'Affectez d’abord ces agents ailleurs. Un agent lui-même en demande de suppression compte jusqu’à la décision.',
});

/** Graphe de suppression de chaque modèle soumis à la suppression logique. */
export const GRAPHE_SUPPRESSION: Readonly<
  Record<ModeleSuppression, DefinitionModele>
> = {
  personne: {
    type: 'Personne',
    cle: 'id',
    cleNumerique: true,
    libelle: (l) => nomComplet(l) || `Personne ${l.id}`,
  },
  agent: {
    type: 'Agent',
    cle: 'id',
    cleNumerique: true,
    include: avecPersonne,
    libelle: (l) => `${nomComplet(l.personne)} (matricule ${l.matricule})`,
    fichiers: (l) => [l.carteProfessionnellePath],
    regroupements: [{ modele: 'personne', ou: (l) => ({ id: l.id }) }],
    filles: [
      {
        modele: 'conjoint',
        ou: (l) => ({ familleAgent: { agentMatricule: l.matricule } }),
      },
      {
        modele: 'enfant',
        ou: (l) => ({ familleAgent: { agentMatricule: l.matricule } }),
      },
      { modele: 'beneficiaire', ou: (l) => beneficiaireDe(l).ou(l) },
    ],
  },
  familleAgent: {
    type: 'Membre de la famille',
    cle: 'id',
    cleNumerique: true,
    include: avecPersonne,
    libelle: (l) => nomComplet(l.personne) || `Membre ${l.id}`,
    fichiers: (l) => [l.carteSocialePath],
  },
  conjoint: {
    type: 'Conjoint',
    cle: 'id',
    cleNumerique: true,
    include: membre,
    libelle: (l) => nomComplet(l.familleAgent?.personne) || `Conjoint ${l.id}`,
    regroupements: [
      { modele: 'familleAgent', ou: (l) => ({ id: l.id }) },
      { modele: 'personne', ou: (l) => ({ id: l.id }) },
    ],
    filles: [{ modele: 'beneficiaire', ou: (l) => ({ id: l.id }) }],
  },
  enfant: {
    type: 'Enfant',
    cle: 'id',
    cleNumerique: true,
    include: membre,
    libelle: (l) => nomComplet(l.familleAgent?.personne) || `Enfant ${l.id}`,
    regroupements: [
      { modele: 'familleAgent', ou: (l) => ({ id: l.id }) },
      { modele: 'personne', ou: (l) => ({ id: l.id }) },
    ],
    filles: [{ modele: 'beneficiaire', ou: (l) => ({ id: l.id }) }],
  },
  beneficiaire: {
    type: 'Bénéficiaire',
    cle: 'id',
    cleNumerique: true,
    include: avecPersonne,
    libelle: (l) => `${nomComplet(l.personne)} (IDP ${l.idp})`.trim(),
    filles: [
      { modele: 'attestation', ou: (l) => ({ idpBeneficiaire: l.idp }) },
    ],
  },
  attestation: {
    type: 'Attestation',
    cle: 'id',
    cleNumerique: true,
    libelle: (l) => `Attestation n° ${l.id} — ${l.naturePrestation}`,
    fichiers: (l) => [l.attestationPath],
  },
  categorieAgent: {
    type: 'Catégorie d’agent',
    cle: 'id',
    cleNumerique: true,
    libelle: (l) => String(l.codeCategory),
    detachements: [
      { modele: 'agent', champ: 'categorieID', valeur: (l) => l.codeCategory },
    ],
  },
  structureOrganisationnelle: {
    type: 'Structure organisationnelle',
    cle: 'id',
    cleNumerique: false,
    libelle: (l) => String(l.id),
  },
  agence: {
    type: 'Agence',
    cle: 'codeAgence',
    cleNumerique: false,
    libelle: (l) => `${l.nomAgence} (${l.codeAgence})`,
    regroupements: [
      {
        modele: 'structureOrganisationnelle',
        ou: (l) => ({ id: l.codeAgence }),
      },
    ],
    bloquants: [agentsRattaches('codeAgence')],
  },
  direction: {
    type: 'Direction',
    cle: 'codeDirection',
    cleNumerique: false,
    libelle: (l) => `${l.nom} (${l.codeDirection})`,
    regroupements: [
      {
        modele: 'structureOrganisationnelle',
        ou: (l) => ({ id: l.codeDirection }),
      },
    ],
    filles: [
      { modele: 'service', ou: (l) => ({ codeDirection: l.codeDirection }) },
    ],
    bloquants: [agentsRattaches('codeDirection')],
  },
  service: {
    type: 'Service',
    cle: 'codeService',
    cleNumerique: false,
    libelle: (l) => `${l.nom} (${l.codeService})`,
    detachements: [
      { modele: 'agent', champ: 'serviceID', valeur: (l) => l.codeService },
    ],
  },
  prestataire: {
    type: 'Prestataire',
    cle: 'id',
    cleNumerique: true,
    libelle: (l) => String(l.nom),
    fichiers: (l) => [l.conventionPath],
    filles: [{ modele: 'attestation', ou: (l) => ({ prestataireID: l.id }) }],
  },
  // Les attestations ne bloquent pas : elles gardent leur texte et leur lien.
  prestation: {
    type: 'Prestation',
    cle: 'id',
    cleNumerique: true,
    libelle: (l) => String(l.nom),
    filles: [
      {
        modele: 'prestataire',
        ou: (l) => ({ prestations: { some: { prestationID: l.id } } }),
      },
    ],
    fillesBloquantes: {
      conseil: 'Retirez-la de ces prestataires avant de demander sa suppression.',
    },
  },
  lieu: {
    type: 'Lieu',
    cle: 'id',
    cleNumerique: true,
    libelle: (l) => String(l.nom),
    filles: [{ modele: 'prestataire', ou: (l) => ({ lieuID: l.id }) }],
    fillesBloquantes: {
      conseil: 'Rattachez ces prestataires à un autre lieu avant de demander sa suppression.',
    },
  },
  categoriePrestataire: {
    type: 'Catégorie de prestataire',
    cle: 'id',
    cleNumerique: true,
    libelle: (l) => String(l.nom),
    filles: [{ modele: 'prestataire', ou: (l) => ({ categorieID: l.id }) }],
  },
};

/** Clé Prisma d'une ligne à partir de l'identifiant texte stocké. */
export function cleDe(
  modele: ModeleSuppression,
  identifiant: string,
): Record<string, string | number> {
  const definition = GRAPHE_SUPPRESSION[modele];
  return {
    [definition.cle]: definition.cleNumerique
      ? Number(identifiant)
      : identifiant,
  };
}

/** Indique si le nom de modèle fait partie du graphe de suppression. */
export const estModeleSuppression = (
  valeur: string,
): valeur is ModeleSuppression => valeur in GRAPHE_SUPPRESSION;

/**
 * Clés étrangères vers un parent soumis à la suppression logique. Une ligne
 * ne peut pas être créée ou rattachée à un parent en attente ou supprimé :
 * elle échapperait à la demande et resterait orpheline.
 */
export interface ReferenceParente {
  champ: string;
  parent: ModeleSuppression;
  cleParent: string;
}

/** Clés étrangères vers un parent soumis à la suppression logique, par modèle. */
export const REFERENCES_PARENTES: Readonly<
  Partial<Record<ModeleSuppression, ReferenceParente[]>>
> = {
  agent: [
    { champ: 'id', parent: 'personne', cleParent: 'id' },
    {
      champ: 'structureID',
      parent: 'structureOrganisationnelle',
      cleParent: 'id',
    },
    { champ: 'serviceID', parent: 'service', cleParent: 'codeService' },
    {
      champ: 'categorieID',
      parent: 'categorieAgent',
      cleParent: 'codeCategory',
    },
  ],
  familleAgent: [
    { champ: 'id', parent: 'personne', cleParent: 'id' },
    { champ: 'agentMatricule', parent: 'agent', cleParent: 'matricule' },
  ],
  conjoint: [{ champ: 'id', parent: 'familleAgent', cleParent: 'id' }],
  enfant: [{ champ: 'id', parent: 'familleAgent', cleParent: 'id' }],
  beneficiaire: [{ champ: 'id', parent: 'personne', cleParent: 'id' }],
  attestation: [
    { champ: 'prestataireID', parent: 'prestataire', cleParent: 'id' },
    { champ: 'idpBeneficiaire', parent: 'beneficiaire', cleParent: 'idp' },
    { champ: 'prestationID', parent: 'prestation', cleParent: 'id' },
  ],
  agence: [
    {
      champ: 'codeAgence',
      parent: 'structureOrganisationnelle',
      cleParent: 'id',
    },
  ],
  direction: [
    {
      champ: 'codeDirection',
      parent: 'structureOrganisationnelle',
      cleParent: 'id',
    },
  ],
  service: [
    { champ: 'codeDirection', parent: 'direction', cleParent: 'codeDirection' },
  ],
  prestataire: [
    { champ: 'lieuID', parent: 'lieu', cleParent: 'id' },
    { champ: 'categorieID', parent: 'categoriePrestataire', cleParent: 'id' },
  ],
};

/**
 * Éléments qu'une demande peut viser, avec l'identifiant qu'en connaît
 * l'interface (ex. le matricule d'un agent). Les tables de regroupement et le
 * bénéficiaire ne sont jamais des racines.
 */
export const RACINES_SUPPRESSION = {
  agent: { modele: 'agent', champ: 'matricule', numerique: true },
  conjoint: { modele: 'conjoint', champ: 'id', numerique: true },
  enfant: { modele: 'enfant', champ: 'id', numerique: true },
  attestation: { modele: 'attestation', champ: 'id', numerique: true },
  prestataire: { modele: 'prestataire', champ: 'id', numerique: true },
  prestation: { modele: 'prestation', champ: 'id', numerique: true },
  lieu: { modele: 'lieu', champ: 'id', numerique: true },
  categoriePrestataire: {
    modele: 'categoriePrestataire',
    champ: 'id',
    numerique: true,
  },
  categorieAgent: { modele: 'categorieAgent', champ: 'id', numerique: true },
  agence: { modele: 'agence', champ: 'codeAgence', numerique: false },
  direction: { modele: 'direction', champ: 'codeDirection', numerique: false },
  service: { modele: 'service', champ: 'codeService', numerique: false },
} as const satisfies Record<
  string,
  { modele: ModeleSuppression; champ: string; numerique: boolean }
>;

/** Ressource qu'une demande peut viser. */
export type RacineSuppression = keyof typeof RACINES_SUPPRESSION;

/** Liste des ressources qu'une demande peut viser. */
export const RESSOURCES_RACINES = Object.keys(
  RACINES_SUPPRESSION,
) as RacineSuppression[];
