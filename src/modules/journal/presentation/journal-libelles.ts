/**
 * Traduction du journal technique en langage métier.
 *
 * Pour rendre lisible une nouvelle table journalisée, ajouter une entrée dans
 * `TABLES` (libellé, désignation de la ligne, références des clés étrangères)
 * et, si besoin, ses colonnes dans `COLONNES`.
 */
import type { OperationJournal } from '../../../generated/prisma/enums.js';

/** Valeurs brutes d'une ligne, telles qu'enregistrées par le trigger. */
export type Instantane = Record<string, unknown>;

/** Références résolues : nom de référence → (clé → libellé). */
export type References = ReadonlyMap<string, ReadonlyMap<string, string>>;

/**
 * Référence vers une table : requête renvoyant `(cle, libelle)` pour une liste
 * de clés (`$1`, tableau de texte). Requêtes fixes, aucun identifiant dynamique.
 */
export const REFERENCES: Readonly<Record<string, string>> = {
  personne: `SELECT id::text AS cle, nom || ' ' || prenom AS libelle
               FROM identifiant.personnes WHERE id::text = ANY($1)`,
  agent: `SELECT a.matricule::text AS cle,
                 p.nom || ' ' || p.prenom || ' (matricule ' || a.matricule || ')' AS libelle
            FROM personnel.agents a JOIN identifiant.personnes p ON p.id = a.id
           WHERE a.matricule::text = ANY($1)`,
  beneficiaire: `SELECT b.idp AS cle, p.nom || ' ' || p.prenom AS libelle
                   FROM pec.beneficiaires b JOIN identifiant.personnes p ON p.id = b.id
                  WHERE b.idp = ANY($1)`,
  structure: `SELECT s.id AS cle, coalesce(d.nom, a.nom_agence, s.id) AS libelle
                FROM personnel.structure_organisationnelle s
                LEFT JOIN personnel.directions d ON d.code_direction = s.id
                LEFT JOIN personnel.agences a ON a.code_agence = s.id
               WHERE s.id = ANY($1)`,
  direction: `SELECT code_direction AS cle, nom AS libelle
                FROM personnel.directions WHERE code_direction = ANY($1)`,
  service: `SELECT code_service AS cle, nom AS libelle
              FROM personnel.services WHERE code_service = ANY($1)`,
  lieu: `SELECT id::text AS cle, nom AS libelle FROM pec.lieux WHERE id::text = ANY($1)`,
  motifRefus: `SELECT id::text AS cle, libelle
                 FROM pec.motifs_refus WHERE id::text = ANY($1)`,
  categoriePrestataire: `SELECT id::text AS cle, nom AS libelle
                           FROM pec.categories_prestataire WHERE id::text = ANY($1)`,
  prestataire: `SELECT id::text AS cle, nom AS libelle
                  FROM pec.prestataires WHERE id::text = ANY($1)`,
  prestation: `SELECT id::text AS cle, nom AS libelle
                 FROM pec.prestations WHERE id::text = ANY($1)`,
  utilisateur: `SELECT id::text AS cle, nom AS libelle
                  FROM utilisateur.utilisateur WHERE id::text = ANY($1)`,
  role: `SELECT id::text AS cle, nom AS libelle FROM securite.roles WHERE id::text = ANY($1)`,
  groupe: `SELECT id::text AS cle, nom AS libelle FROM securite.groupes WHERE id::text = ANY($1)`,
  permission: `SELECT id::text AS cle, nom AS libelle
                 FROM securite.permissions WHERE id::text = ANY($1)`,
};

/** Description métier d'une table journalisée. */
export interface DefinitionTable {
  /** Nom de l'élément au singulier, avec majuscule. */
  libelle: string;
  /** Références nécessaires à la désignation : colonne → référence. */
  referencesDesignation?: Readonly<Record<string, string>>;
  /** Désignation lisible de la ligne, sans identifiant technique. */
  designation: (ligne: Instantane, refs: References) => string;
  /** Colonnes clés étrangères affichées par leur libellé : colonne → référence. */
  clesEtrangeres?: Readonly<Record<string, string>>;
  /** Colonnes de cette table jamais affichées, en plus de `COLONNES_MASQUEES`. */
  colonnesMasquees?: readonly string[];
  /** Libellés d'opération propres à la table ; à défaut, ceux de `OPERATIONS`. */
  operations?: Readonly<Partial<Record<OperationJournal, string>>>;
}

/** Convertit une valeur en texte ; vide si elle est absente. */
const texte = (valeur: unknown): string =>
  valeur === null || valeur === undefined ? '' : String(valeur);

/** Libellé résolu d'une clé dans une référence, ou `undefined`. */
const ref = (refs: References, nom: string, cle: unknown): string | undefined =>
  cle === null || cle === undefined ? undefined : refs.get(nom)?.get(String(cle));

/** Nom de la personne portant le même identifiant que la ligne, sinon la valeur par défaut. */
const personneDe = (ligne: Instantane, refs: References, defaut: string) =>
  ref(refs, 'personne', ligne.id) ?? defaut;

/** Définitions des tables journalisées, indexées par `schema.table`. */
export const TABLES: Readonly<Record<string, DefinitionTable>> = {
  'identifiant.personnes': {
    libelle: 'Personne',
    designation: (l) => `${texte(l.nom)} ${texte(l.prenom)}`.trim(),
  },
  'personnel.agents': {
    libelle: 'Agent',
    referencesDesignation: { id: 'personne' },
    designation: (l, r) =>
      `${personneDe(l, r, 'Agent')} (matricule ${texte(l.matricule)})`,
    clesEtrangeres: {
      structure_orga_id: 'structure',
      code_service: 'service',
    },
  },
  'personnel.categories_agents': {
    libelle: 'Catégorie d’agent',
    designation: (l) => texte(l.code_category),
  },
  'personnel.famille_agents': {
    libelle: 'Membre de la famille',
    referencesDesignation: { id: 'personne' },
    designation: (l, r) => personneDe(l, r, 'Membre de la famille'),
    clesEtrangeres: { agent_matricule: 'agent' },
  },
  'personnel.conjoints': {
    libelle: 'Conjoint',
    referencesDesignation: { id: 'personne' },
    designation: (l, r) => personneDe(l, r, 'Conjoint'),
  },
  'personnel.enfants': {
    libelle: 'Enfant',
    referencesDesignation: { id: 'personne' },
    designation: (l, r) => personneDe(l, r, 'Enfant'),
  },
  'personnel.structure_organisationnelle': {
    libelle: 'Structure organisationnelle',
    referencesDesignation: { id: 'structure' },
    designation: (l, r) => ref(r, 'structure', l.id) ?? texte(l.id),
  },
  'personnel.directions': {
    libelle: 'Direction',
    designation: (l) => texte(l.nom),
  },
  'personnel.services': {
    libelle: 'Service',
    designation: (l) => texte(l.nom),
    clesEtrangeres: { code_direction: 'direction' },
  },
  'personnel.agences': {
    libelle: 'Agence',
    designation: (l) => texte(l.nom_agence),
  },
  'pec.prestataires': {
    libelle: 'Prestataire',
    designation: (l) => texte(l.nom),
    clesEtrangeres: { lieu_id: 'lieu', categorie_id: 'categoriePrestataire' },
  },
  'pec.prestations': { libelle: 'Prestation', designation: (l) => texte(l.nom) },
  'pec.prestataire_prestations': {
    libelle: 'Prestation d’un prestataire',
    referencesDesignation: { prestataire_id: 'prestataire', prestation_id: 'prestation' },
    designation: (l, r) =>
      `${ref(r, 'prestation', l.prestation_id) ?? 'Prestation'} — ${ref(r, 'prestataire', l.prestataire_id) ?? 'Prestataire'}`,
    clesEtrangeres: { prestataire_id: 'prestataire', prestation_id: 'prestation' },
    // Cocher ou décocher une prestation ne crée ni ne supprime la prestation.
    operations: { CREATION: 'Ajout', SUPPRESSION_PHYSIQUE: 'Retrait' },
  },
  'pec.lieux': { libelle: 'Lieu', designation: (l) => texte(l.nom) },
  'pec.categories_prestataire': {
    libelle: 'Catégorie de prestataire',
    designation: (l) => texte(l.nom),
  },
  'pec.beneficiaires': {
    libelle: 'Bénéficiaire',
    referencesDesignation: { id: 'personne' },
    designation: (l, r) => personneDe(l, r, 'Bénéficiaire'),
  },
  'pec.attestations': {
    libelle: 'Attestation de prise en charge',
    referencesDesignation: { beneficiaire_id: 'beneficiaire' },
    designation: (l, r) => {
      const beneficiaire = ref(r, 'beneficiaire', l.beneficiaire_id);
      const date = formaterValeur('dt_pec', l.dt_pec);
      return beneficiaire
        ? `Attestation du ${date} pour ${beneficiaire}`
        : `Attestation du ${date}`;
    },
    clesEtrangeres: {
      prestataire_id: 'prestataire',
      beneficiaire_id: 'beneficiaire',
      motif_refus_id: 'motifRefus',
    },
    // `nature_prestation` porte déjà le nom de la prestation.
    colonnesMasquees: ['prestation_id'],
  },
  'utilisateur.utilisateur': {
    libelle: 'Utilisateur',
    designation: (l) => texte(l.nom),
  },
  'securite.roles': { libelle: 'Rôle', designation: (l) => texte(l.nom) },
  'securite.groupes': { libelle: 'Groupe', designation: (l) => texte(l.nom) },
  'securite.utilisateur_roles': {
    libelle: 'Rôle d’un utilisateur',
    referencesDesignation: { utilisateur_id: 'utilisateur', role_id: 'role' },
    designation: (l, r) =>
      `${ref(r, 'role', l.role_id) ?? 'Rôle supprimé'} — ${ref(r, 'utilisateur', l.utilisateur_id) ?? 'utilisateur supprimé'}`,
    clesEtrangeres: { utilisateur_id: 'utilisateur', role_id: 'role' },
    colonnesMasquees: ['attribue_le'],
    operations: { CREATION: 'Rôle donné', SUPPRESSION_PHYSIQUE: 'Rôle retiré' },
  },
  'securite.groupe_membres': {
    libelle: 'Membre d’un groupe',
    referencesDesignation: { utilisateur_id: 'utilisateur', groupe_id: 'groupe' },
    designation: (l, r) =>
      `${ref(r, 'groupe', l.groupe_id) ?? 'Groupe supprimé'} — ${ref(r, 'utilisateur', l.utilisateur_id) ?? 'utilisateur supprimé'}`,
    clesEtrangeres: { utilisateur_id: 'utilisateur', groupe_id: 'groupe' },
    colonnesMasquees: ['ajoute_le'],
    operations: { CREATION: 'Ajout au groupe', SUPPRESSION_PHYSIQUE: 'Retrait du groupe' },
  },
  'securite.role_permissions': {
    libelle: 'Permission d’un rôle',
    referencesDesignation: { role_id: 'role', permission_id: 'permission' },
    designation: (l, r) =>
      `${ref(r, 'permission', l.permission_id) ?? 'Permission supprimée'} — ${ref(r, 'role', l.role_id) ?? 'rôle supprimé'}`,
    clesEtrangeres: { role_id: 'role', permission_id: 'permission' },
    operations: { CREATION: 'Permission donnée', SUPPRESSION_PHYSIQUE: 'Permission retirée' },
  },
  'securite.groupe_roles': {
    libelle: 'Rôle d’un groupe',
    referencesDesignation: { role_id: 'role', groupe_id: 'groupe' },
    designation: (l, r) =>
      `${ref(r, 'role', l.role_id) ?? 'Rôle supprimé'} — ${ref(r, 'groupe', l.groupe_id) ?? 'groupe supprimé'}`,
    clesEtrangeres: { role_id: 'role', groupe_id: 'groupe' },
    colonnesMasquees: ['attribue_le'],
    operations: { CREATION: 'Rôle donné', SUPPRESSION_PHYSIQUE: 'Rôle retiré' },
  },
  'securite.invitations': {
    libelle: 'Invitation',
    designation: (l) => `Invitation de ${texte(l.email)}`,
    clesEtrangeres: { utilisateur_id: 'utilisateur', creee_par_id: 'utilisateur' },
  },
};

/** Libellés des opérations. */
export const OPERATIONS: Readonly<Record<OperationJournal, string>> = {
  CREATION: 'Création',
  MODIFICATION: 'Modification',
  DEMANDE_SUPPRESSION: 'Demande de suppression',
  SUPPRESSION_APPROUVEE: 'Suppression approuvée',
  SUPPRESSION_REFUSEE: 'Suppression refusée',
  SUPPRESSION_PHYSIQUE: 'Suppression définitive',
};

/** Libellés techniques d'anciennes entrées, remplacés à l'affichage. */
export const ANCIENS_LIBELLES: Readonly<Record<string, string>> = {
  'Callback OIDC et création de la session BFF': 'Connexion à l’application',
};

/** Colonnes techniques jamais affichées. */
export const COLONNES_MASQUEES = new Set([
  'id',
  'created_at',
  'updated_at',
  'created_by',
  'updated_by',
  'keycloak_id',
  'suppressionStatut',
  'cle',
]);

/** Libellés de colonnes ; à défaut, le nom est mis en forme automatiquement. */
export const COLONNES: Readonly<Record<string, string>> = {
  nom: 'Nom',
  prenom: 'Prénom',
  dt_naissance: 'Date de naissance',
  sexe: 'Sexe',
  cause_suppression: 'Motif de suppression',
  matricule: 'Matricule',
  observation_matricule: 'Observation sur le matricule',
  carte_professionnelle_path: 'Carte professionnelle',
  dt_entree: 'Date d’entrée',
  agent_type: 'Type d’agent',
  structure_orga_id: 'Structure',
  code_service: 'Service',
  categorie_id: 'Catégorie',
  statut_pec: 'Statut de prise en charge',
  fonction: 'Fonction',
  code_category: 'Code de catégorie',
  num_conjoint: 'Numéro de conjoint',
  num_enfant: 'Numéro d’enfant',
  carte_sociale_path: 'Carte sociale',
  agent_matricule: 'Agent',
  structure_organisationnelle_type: 'Type de structure',
  code_direction: 'Direction',
  code_agence: 'Code agence',
  nom_agence: 'Nom de l’agence',
  adresse: 'Adresse',
  status_prestataire: 'Statut du prestataire',
  nif: 'NIF',
  stat: 'STAT',
  dt_debut_convention: 'Début de convention',
  dt_fin_convention: 'Fin de convention',
  // Colonne retirée le 24/12/2026, encore présente dans les anciennes entrées.
  liste_prestation: 'Prestations',
  lieu_id: 'Lieu',
  convention_path: 'Convention',
  echeance_renouvellement: 'Échéance de renouvellement',
  echenace_resiliation: 'Échéance de résiliation',
  observation: 'Observation',
  idp: 'IDP',
  observation_idp: 'Observation IDP',
  attestation_path: 'Document d’attestation',
  dt_validation: 'Date de validation',
  dt_expiration: 'Date d’expiration',
  dt_utilisation: 'Date d’utilisation',
  dt_refus: 'Date de refus',
  motif_refus_id: 'Motif de refus',
  explication_refus: 'Explication du refus',
  nature_prestation: 'Prestation',
  service_prestataire: 'Service du prestataire',
  prestataire_id: 'Prestataire',
  prestation_id: 'Prestation',
  beneficiaire_id: 'Bénéficiaire',
  statut: 'Statut',
  dt_pec: 'Date de prise en charge',
  code: 'Code',
  description: 'Description',
  type: 'Type',
  actif: 'Actif',
  est_systeme: 'Rôle système',
  email: 'Adresse e-mail',
  profil: 'Photo de profil',
  expire_le: 'Expire le',
  envoyee_le: 'Envoyée le',
  acceptee_le: 'Acceptée le',
  derniere_erreur: 'Dernière erreur',
  utilisateur_id: 'Utilisateur concerné',
  role_id: 'Rôle',
  groupe_id: 'Groupe',
  permission_id: 'Permission',
  super_admin: 'Titre de super admin',
  premiere_connexion_le: 'Première connexion',
  creee_par_id: 'Créée par',
};

/** Fuseau horaire d'affichage des dates du journal. */
export const FUSEAU_HORAIRE = 'Indian/Antananarivo';

const DATE_SEULE = /^\d{4}-\d{2}-\d{2}(T00:00:00(\.0+)?(Z|\+00:00)?)?$/;
const DATE_HEURE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

/** Libellé d'une colonne : celui de `COLONNES`, sinon le nom mis en forme (« date_entree » → « Date entree »). */
export function libelleColonne(colonne: string): string {
  if (COLONNES[colonne]) return COLONNES[colonne];
  const mots = colonne
    .replace(/_path$/, '')
    .replace(/^dt_/, 'date_')
    .replace(/([a-z])([A-Z])/g, '$1_$2')
    .split('_')
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return mots.charAt(0).toUpperCase() + mots.slice(1);
}

/** Valeur lisible : dates françaises, booléens, fichiers, valeurs vides. */
export function formaterValeur(colonne: string, valeur: unknown): string {
  if (valeur === null || valeur === undefined || valeur === '') return '—';
  if (typeof valeur === 'boolean') return valeur ? 'Oui' : 'Non';
  if (colonne.endsWith('_path') || colonne === 'profil') return 'Document joint';
  if (Array.isArray(valeur)) return valeur.map((v) => String(v)).join(', ');
  if (typeof valeur === 'string') {
    if (DATE_SEULE.test(valeur)) {
      return new Date(valeur.slice(0, 10) + 'T12:00:00Z').toLocaleDateString(
        'fr-FR',
        { timeZone: 'UTC' },
      );
    }
    // Valeur d'énumération (EN_ATTENTE, VALIDEE…) → « En attente », « Validee ».
    if (/^[A-Z][A-Z_]+$/.test(valeur)) {
      const mots = valeur.replace(/_/g, ' ').toLowerCase();
      return mots.charAt(0).toUpperCase() + mots.slice(1);
    }
    if (DATE_HEURE.test(valeur)) {
      return new Date(valeur).toLocaleString('fr-FR', {
        timeZone: FUSEAU_HORAIRE,
        dateStyle: 'short',
        timeStyle: 'short',
      });
    }
  }
  if (typeof valeur === 'object') return JSON.stringify(valeur);
  return String(valeur);
}
