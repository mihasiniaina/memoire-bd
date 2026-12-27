import { BadRequestException, Injectable } from '@nestjs/common';
import { dateAujourdhuiAntananarivo } from '../../../common/date.util.js';
import type { ImageCategory } from '../../../common/settings/storage.settings.js';
import { cleTexte } from '../../../common/utils/cle-texte.js';
import { sansFiltreSuppression } from '../../../infrastructure/prisma/extension/soft-delete.extension.js';
import { FileStorageService } from '../../../infrastructure/storage/file-storage.service.js';
import { ReadAgentCategoryUseCase } from '../../agent-category/use-cases/agent-category.read.js';
import { FamilleAgentRepository } from '../../agent-family/repositories/agent-family.repository.js';
import type { ReadAgentFamily } from '../../agent-family/types/agent-family.types.js';
import { SaveConjointUseCase } from '../../agent-family/use-cases/conjoint.save.js';
import { UpdateConjointUseCase } from '../../agent-family/use-cases/conjoint.update.js';
import { SaveEnfantUseCase } from '../../agent-family/use-cases/enfant.save.js';
import { UpdateEnfantUseCase } from '../../agent-family/use-cases/enfant.update.js';
import { AgentRepository } from '../../agent/repositories/agent.repository.js';
import { BackOfficeFrontOffice } from '../../agent/types/agent.enum.types.js';
import { AgentType, StatutPEC, type ReadPersonneAgent } from '../../agent/types/agent.types.js';
import { RetireAgentUseCase } from '../../agent/use-cases/agent.retire.js';
import { SaveAgentUseCase } from '../../agent/use-cases/agent.save.js';
import { UpdateAgentUseCase } from '../../agent/use-cases/agent.update.js';
import { BeneficiaryRepository } from '../../beneficiary/repositories/beneficiary.repository.js';
import type { CodeFamille } from '../../beneficiary/types/idp.types.js';
import { buildCodeFamille } from '../../beneficiary/utils/build-idp.js';
import { ReadAllAgencesUseCase } from '../../organizational-structure/use-cases/agence.read.js';
import { ReadAllDirectionsUseCase } from '../../organizational-structure/use-cases/direction.read.js';
import { Sexe } from '../../personne/personne.types.js';
import { PERMISSIONS } from '../../securite/permissions/permission-codes.js';
import { ValeurRefusee, type Champ, type OptionChamp, type Valeurs } from '../domain/complement.js';
import { enClair, enJour, jour } from '../domain/etat-affiche.js';
import {
  action, choix, consultation, facultatif, schema, texte, type ContexteOutil, type LigneProposition, type Outil, type Proposition,
} from '../domain/outil.js';
import {
  AgentArgs, AjouterMembreArgs, CreerAgentArgs, ListeAgentsArgs, MembreArgs, ModifierAgentArgs, ModifierMembreArgs, SITUATIONS,
} from '../dtos/arguments-outils.dto.js';

const { agents: DROITS, famillesAgents: DROITS_FAMILLES, structures, categories, beneficiaires } = PERMISSIONS;
const CONSULTE = [DROITS.lire, structures.lire, categories.lire, beneficiaires.lire];
const CONSULTE_FAMILLE = [DROITS_FAMILLES.lire, DROITS.lire, beneficiaires.lire];
const NAISSANCE_MIN = '1900-01-01';
const LIGNES_MAXIMUM = 30;

const { AGENCE, DIRECTION, RETRAITE } = BackOfficeFrontOffice;
const AFFECTATIONS: Record<BackOfficeFrontOffice, string> = { AGENCE: 'Agence', DIRECTION: 'Direction', RETRAITE: 'Retraité' };
const NOMS_SITUATIONS = { EN_ACTIVITE: 'En activité', RETRAITE: 'Retraité' } as const;
const SEXES: Record<Sexe, string> = { MASCULIN: 'Masculin', FEMININ: 'Féminin' };
const SYNONYMES_SEXE: Record<Sexe, readonly string[]> = {
  MASCULIN: ['homme', 'garçon', 'fils', 'M', 'H'], FEMININ: ['femme', 'fille', 'F'],
};
const STATUTS: Record<StatutPEC, string> = {
  AGENT: 'Agent', CHEF_SERVICE: 'Chef de service', CHEF_AGENCE: 'Chef d’agence', DIRECTEUR: 'Directeur',
};

/** Ce qui se modifie sur un agent. Le matricule n'en fait pas partie : il ne change plus après la création. */
type Fiche = Omit<CreerAgentArgs, 'matricule'>;
const NOMS_CHAMPS = {
  nom: 'Nom', prenom: 'Prénom', sexe: 'Sexe', dateNaissance: 'Date de naissance', dateEntree: 'Date d’entrée',
  backOfficeFrontOffice: 'Affectation', structureID: 'Agence ou direction', codeService: 'Service', fonction: 'Fonction',
  statutPEC: 'Statut PEC', categorieID: 'Catégorie', observationMatricule: 'Observation',
} as const satisfies Record<keyof Fiche, string>;
const CHAMPS_FICHE = Object.keys(NOMS_CHAMPS) as (keyof Fiche)[];
const FEMININS: (keyof Fiche)[] = ['fonction', 'categorieID', 'observationMatricule'];

type Identite = Pick<Fiche, 'nom' | 'prenom' | 'sexe' | 'dateNaissance'>;
const CHAMPS_IDENTITE = ['nom', 'prenom', 'sexe', 'dateNaissance'] as const satisfies readonly (keyof Identite)[];

type LienFamille = Exclude<CodeFamille, 'AGENT'>;
const MEMBRES = {
  CONJOINT: { cle: 'conjoint', le: 'le conjoint', un: 'un conjoint', dUn: 'd’un conjoint', route: 'spouses' },
  ENFANT: { cle: 'enfant', le: 'l’enfant', un: 'un enfant', dUn: 'd’un enfant', route: 'children' },
} as const satisfies Record<LienFamille, object>;

const enOptions = <T extends string>(noms: Record<T, string>, valeurs = Object.keys(noms) as T[]): OptionChamp[] =>
  valeurs.map((valeur) => ({ valeur, libelle: noms[valeur] }));
/** Nom suivi de son code, comme dans la page Agents : deux services peuvent porter le même nom. */
const nommer = (nom: string, code: string) => (nom === code ? nom : `${nom} (${code})`);
const nomComplet = ({ nom, prenom }: { nom: string; prenom: string }) => `${nom} ${prenom}`;
const nomAgent = (agent: ReadPersonneAgent) => `${nomComplet(agent)} (${agent.agent.matricule})`;
const memePersonne = (a: Omit<Identite, 'sexe'>, b: Omit<Identite, 'sexe'>) =>
  cleTexte(nomComplet(a)) === cleTexte(nomComplet(b)) && enJour(a.dateNaissance) === enJour(b.dateNaissance);
const texteIdentite = ({ nom, prenom, sexe, dateNaissance }: Identite) => ({ nom, prenom, sexe: SEXES[sexe], dateNaissance: enClair(enJour(dateNaissance)!) });
const refuser = (erreurs: Record<string, string>) => {
  if (Object.keys(erreurs).length > 0) throw new ValeurRefusee(erreurs);
};
const dejaActuelle = (donnes: string[]) => new ValeurRefusee(Object.fromEntries(donnes.map((champ) => [champ, 'C’est déjà la valeur actuelle.'])));

const champAgent: Champ = { type: 'personne', nom: 'agent', libelle: 'Agent', question: 'Quel agent ?', parmi: 'AGENT' };
const champMembre = (lien: LienFamille): Champ => ({
  type: 'personne', nom: 'personne', libelle: lien === 'CONJOINT' ? 'Conjoint' : 'Enfant', question: `Quel ${MEMBRES[lien].cle} ?`, parmi: lien,
});

/** Agents et familles : les opérations sont celles de l'API, les contrôles se font avant d'afficher la carte. */
@Injectable()
export class OutilsAgents {
  constructor(
    private readonly beneficiaires: BeneficiaryRepository,
    private readonly agents: AgentRepository,
    private readonly familles: FamilleAgentRepository,
    private readonly agences: ReadAllAgencesUseCase,
    private readonly directions: ReadAllDirectionsUseCase,
    private readonly categories: ReadAgentCategoryUseCase,
    private readonly creation: SaveAgentUseCase,
    private readonly modification: UpdateAgentUseCase,
    private readonly retraite: RetireAgentUseCase,
    private readonly creationConjoint: SaveConjointUseCase,
    private readonly modificationConjoint: UpdateConjointUseCase,
    private readonly creationEnfant: SaveEnfantUseCase,
    private readonly modificationEnfant: UpdateEnfantUseCase,
    private readonly stockage: FileStorageService,
  ) {}

  private champsIdentite(facultatif: boolean, groupe?: string): Champ[] {
    const commun = { facultatif, ...(groupe && { groupe }) };
    return [
      { type: 'texte', nom: 'nom', libelle: NOMS_CHAMPS.nom, question: 'Quel nom ?', longueur: 25, ...commun },
      { type: 'texte', nom: 'prenom', libelle: NOMS_CHAMPS.prenom, question: 'Quel prénom ?', longueur: 100, ...commun },
      { type: 'choix', nom: 'sexe', libelle: NOMS_CHAMPS.sexe, question: 'Quel sexe ?', options: async () => enOptions(SEXES).map((option) => ({ ...option, synonymes: SYNONYMES_SEXE[option.valeur as Sexe] })), ...commun },
      {
        type: 'date', nom: 'dateNaissance', libelle: NOMS_CHAMPS.dateNaissance, question: 'Quelle date de naissance ?',
        bornes: () => ({ min: NAISSANCE_MIN, max: dateAujourdhuiAntananarivo() }), ...commun,
      },
    ];
  }

  /** Mêmes champs pour créer et modifier. À la création, ils sont demandés en trois groupes. */
  private champsAgent(modifier: boolean): Champ[] {
    const champ = (nom: keyof Fiche, groupe: string, reste: Omit<Champ, 'nom' | 'libelle' | 'facultatif'>, facultatif = false): Champ => ({
      nom, libelle: NOMS_CHAMPS[nom], facultatif: modifier || facultatif, ...reste, ...(!modifier && { groupe }),
    });
    const matricule: Champ = {
      type: 'texte', nom: 'matricule', libelle: 'Matricule', question: 'Quel matricule ?', longueur: 9, groupe: 'Identité',
      propose: async () => String(Math.max(0, ...(await this.matriculesPris())) + 1),
      aide: 'Prochain numéro libre, modifiable.',
    };
    return [
      ...this.champsIdentite(modifier, modifier ? undefined : 'Identité'),
      champ('dateEntree', 'Identité', { type: 'date', question: 'Quelle date d’entrée ?', bornes: () => ({ min: NAISSANCE_MIN }) }),
      ...(modifier ? [] : [matricule]),
      champ('backOfficeFrontOffice', 'Affectation', {
        type: 'choix', question: 'Quelle affectation ?', options: async () => enOptions(AFFECTATIONS, modifier ? [AGENCE, DIRECTION] : undefined),
      }),
      champ('structureID', 'Affectation', {
        type: 'choix', question: 'Quelle agence ou direction ?', depend: 'backOfficeFrontOffice', pour: [AGENCE, DIRECTION],
        options: async () => (await this.structures()).structures,
      }),
      champ('codeService', 'Affectation', {
        type: 'choix', question: 'Quel service ?', depend: 'structureID', options: async () => (await this.structures()).services,
      }, true),
      champ('fonction', 'Affectation', { type: 'texte', question: 'Quelle fonction ?', longueur: 100, depend: 'backOfficeFrontOffice', pour: [AGENCE, DIRECTION] }),
      champ('statutPEC', 'Situation', { type: 'choix', question: 'Quel statut PEC ?', options: async () => enOptions(STATUTS) }),
      champ('categorieID', 'Situation', {
        type: 'choix', question: 'Quelle catégorie ?',
        options: async () => (await this.categories.findAll()).map(({ codeCategory }) => ({ valeur: codeCategory, libelle: codeCategory })),
      }, true),
      champ('observationMatricule', 'Situation', { type: 'texte', question: 'Quelle observation ?', longueur: 1000, long: true }, true),
    ];
  }

  readonly outils: readonly Outil[] = [
    consultation<ListeAgentsArgs>({
      nom: 'lister_agents',
      titre: 'Lister les agents',
      description: 'Agents d’une agence, d’une direction ou d’un service, ou les retraités. Sans critère : tous. Pour une personne par son nom, utilise rechercher_personnes.',
      parametres: schema({
        structure: facultatif(texte('Nom ou code de l’agence ou de la direction.')),
        service: facultatif(texte('Nom ou code du service.')),
        situation: facultatif(choix(SITUATIONS, 'En activité ou à la retraite.')),
      }),
      champs: [
        { type: 'choix', nom: 'structure', libelle: 'Agence ou direction', question: 'Quelle agence ou direction ?', facultatif: true, options: async () => (await this.structures()).structures.map(({ valeur, libelle, nom }) => ({ valeur, libelle, nom })) },
        { type: 'choix', nom: 'service', libelle: 'Service', question: 'Quel service ?', facultatif: true, options: async () => (await this.structures()).services.map(({ valeur, libelle, nom }) => ({ valeur, libelle, nom })) },
        { type: 'choix', nom: 'situation', libelle: 'Situation', question: 'En activité ou retraité ?', facultatif: true, options: async () => enOptions(NOMS_SITUATIONS) },
      ],
      dto: ListeAgentsArgs,
      permissions: [DROITS.lire, structures.lire],
      executer: async ({ structure, service, situation }, { complet }) => {
        const connues = await this.structures();
        /** Un code désigne un seul élément ; à défaut, on cherche dans les noms. */
        const chercher = (options: OptionChamp[], saisie?: string) => {
          if (!saisie) return undefined;
          const exactes = options.filter(({ valeur, nom }) => [valeur, nom ?? ''].some((mot) => cleTexte(mot) === cleTexte(saisie)));
          return new Set((exactes.length ? exactes : options.filter(({ libelle }) => cleTexte(libelle).includes(cleTexte(saisie)))).map(({ valeur }) => valeur));
        };
        const [voulues, services] = [chercher(connues.structures, structure), chercher(connues.services, service)];
        const trouves = (await this.agents.findAllAgents()).filter(({ agent }) =>
          (!voulues || voulues.has(agent.structureID ?? '')) && (!services || services.has(agent.codeService ?? '')) &&
          (!situation || (agent.agentType === AgentType.AGENT_RETRAITE) === (situation === 'RETRAITE')));
        const elements = trouves.map((agent) => {
          const { structureID, codeService, fonction } = connues.decrire(this.ficheDe(agent, connues.estDirection));
          return { matricule: agent.agent.matricule, nom: agent.nom, prenom: agent.prenom, structure: structureID || AFFECTATIONS.RETRAITE, service: codeService, fonction };
        });
        return { total: elements.length, listeComplete: complet || elements.length <= LIGNES_MAXIMUM, elements: complet ? elements : elements.slice(0, LIGNES_MAXIMUM) };
      },
    }),

    consultation<AgentArgs>({
      nom: 'lire_agent',
      titre: 'Lire la fiche d’un agent',
      description: 'Fiche d’un agent et liste de sa famille, pour répondre à une question : affectation, service, fonction, statut PEC, catégorie, dates, conjoints et enfants.',
      parametres: schema({ agent: texte('IDP ou matricule de l’agent, donné par rechercher_personnes.') }),
      champs: [champAgent],
      dto: AgentArgs,
      permissions: [...CONSULTE, DROITS_FAMILLES.lire],
      executer: async ({ agent: idp }) => {
        const agent = await this.trouverAgent(idp);
        const [connues, membres] = await Promise.all([this.structures(), this.familles.findByAgentMatricule(agent.agent.matricule)]);
        const fiche = this.ficheDe(agent, connues.estDirection);
        const lue = connues.decrire(fiche);
        return {
          matricule: agent.agent.matricule,
          nom: agent.nom,
          prenom: agent.prenom,
          situation: fiche.backOfficeFrontOffice === RETRAITE ? 'RETRAITE' : 'EN_ACTIVITE',
          sexe: agent.sexe,
          dateNaissance: jour(agent.dateNaissance),
          dateEntree: jour(agent.agent.dateEntree),
          affectation: lue.structureID || null,
          service: lue.codeService || null,
          fonction: agent.agent.fonction ?? null,
          statutPEC: lue.statutPEC,
          categorie: agent.agent.categorieID ?? null,
          observation: agent.agent.observationMatricule ?? null,
          famille: trierFamille(membres).map((membre) => ({
            id: membre.id, lien: lienDe(membre), nom: membre.nom, prenom: membre.prenom, sexe: membre.sexe, dateNaissance: jour(membre.dateNaissance),
          })),
        };
      },
    }),

    consultation<AgentArgs>({
      nom: 'afficher_agent',
      titre: 'Afficher un agent, sa famille et leurs cartes',
      description: 'Affiche à l’utilisateur la fiche d’un agent, sa famille et les boutons pour voir les cartes. Pour « montre », « ouvre », « la carte de ». Tu ne reçois pas le contenu.',
      parametres: schema({ agent: texte('IDP ou matricule de l’agent, donné par rechercher_personnes.') }),
      champs: [champAgent],
      dto: AgentArgs,
      permissions: [...CONSULTE, DROITS_FAMILLES.lire],
      // Un IDP commence par le matricule.
      document: ({ agent }) => ({ type: 'agent', agent: Number.parseInt(agent, 10) }),
      executer: async ({ agent }) => ({ nom: nomAgent(await this.trouverAgent(agent)) }),
    }),

    action<CreerAgentArgs>({
      nom: 'creer_agent',
      titre: 'Créer un agent',
      description: '',
      champs: this.champsAgent(false),
      dto: CreerAgentArgs,
      permissions: [DROITS.creer],
      consulte: [DROITS.lire, structures.lire, categories.lire],
      route: 'POST /agents',
      libelleJournal: 'Création d’un agent',
      fichier: { libelle: 'Carte professionnelle', type: 'image' },
      controler: (connues) => this.controler(connues),
      preparer: async (saisie) => {
        const fiche = completer(saisie);
        const connues = await this.structures();
        refuser({ ...(await this.controler(saisie as unknown as Valeurs)), ...connues.controler(fiche) });
        const lu = connues.decrire(fiche);
        const homonyme = (await this.agents.findAllAgents()).find((agent) => memePersonne(agent, fiche));
        const retraite = fiche.backOfficeFrontOffice === RETRAITE;
        const lignes: LigneProposition[] = [
          { champ: NOMS_CHAMPS.sexe, apres: lu.sexe },
          { champ: NOMS_CHAMPS.dateNaissance, apres: lu.dateNaissance },
          { champ: NOMS_CHAMPS.dateEntree, apres: lu.dateEntree },
          { champ: NOMS_CHAMPS.backOfficeFrontOffice, apres: lu.structureID || lu.backOfficeFrontOffice },
          ...(retraite ? [] : [{ champ: NOMS_CHAMPS.codeService, apres: lu.codeService || 'Aucun' }, { champ: NOMS_CHAMPS.fonction, apres: lu.fonction }]),
          { champ: NOMS_CHAMPS.statutPEC, apres: lu.statutPEC },
          { champ: NOMS_CHAMPS.categorieID, apres: lu.categorieID || 'Aucune' },
          ...(lu.observationMatricule ? [{ champ: NOMS_CHAMPS.observationMatricule, apres: lu.observationMatricule }] : []),
          ...(homonyme
            ? [{ champ: 'À savoir', apres: `Un agent du même nom, né le même jour, existe déjà : matricule ${homonyme.agent.matricule}. Vérifiez que ce n’est pas la même personne.` }]
            : []),
        ];
        return { titre: `Créer l’agent ${nomComplet(fiche)} (${saisie.matricule})`, lignes };
      },
      executer: async (saisie, contexte) => {
        await this.avecImage(contexte, 'carteProfessionnelle', (carteProfessionnellePath) =>
          this.creation.execute({ ...completer(saisie), matricule: saisie.matricule, carteProfessionnellePath }));
        return `C’est fait : l’agent ${nomComplet(saisie)} (${saisie.matricule}) est créé, avec sa carte professionnelle.`;
      },
    }),

    action<ModifierAgentArgs>({
      nom: 'modifier_agent',
      titre: 'Modifier un agent',
      description: '',
      champs: [champAgent, ...this.champsAgent(true)],
      dto: ModifierAgentArgs,
      permissions: [DROITS.modifier],
      consulte: CONSULTE,
      route: 'PATCH /agents/:matricule',
      libelleJournal: 'Modification d’un agent',
      controler: (connues) => this.controler(connues),
      actuels: async ({ agent }) => {
        const connues = await this.structures();
        return connues.decrire(this.ficheDe(await this.trouverAgent(String(agent)), connues.estDirection));
      },
      preparer: async (demande) => (await this.comparer(demande)).proposition,
      executer: async (demande, _contexte, version) => {
        const { actuel, change } = await this.comparer(demande);
        await this.modification.updatePartial({ matricule: actuel.agent.matricule, ...change }, version);
        return `C’est fait : l’agent ${nomComplet({ ...actuel, ...change })} (${actuel.agent.matricule}) est modifié.`;
      },
    }),

    action<AgentArgs>({
      nom: 'mettre_a_la_retraite',
      titre: 'Mettre un agent à la retraite',
      description: '',
      champs: [champAgent],
      dto: AgentArgs,
      permissions: [DROITS.modifier],
      consulte: [DROITS.lire, structures.lire, beneficiaires.lire],
      route: 'PATCH /agents/:matricule/retire',
      libelleJournal: 'Mise à la retraite d’un agent',
      preparer: async ({ agent: idp }) => {
        const agent = await this.trouverAgent(idp);
        if (agent.agent.agentType === AgentType.AGENT_RETRAITE) throw new ValeurRefusee({ agent: `${nomAgent(agent)} est déjà à la retraite. Choisissez un autre agent.` });
        const connues = await this.structures();
        const lu = connues.decrire(this.ficheDe(agent, connues.estDirection));
        return {
          titre: `Mettre à la retraite ${nomAgent(agent)}`,
          lignes: [
            { champ: 'Situation', avant: NOMS_SITUATIONS.EN_ACTIVITE, apres: NOMS_SITUATIONS.RETRAITE },
            { champ: 'Structure', avant: lu.structureID, apres: 'Aucune' },
            ...(lu.codeService ? [{ champ: NOMS_CHAMPS.codeService, avant: lu.codeService, apres: 'Aucun' }] : []),
            { champ: NOMS_CHAMPS.fonction, avant: lu.fonction, apres: 'Aucune' },
            { champ: 'À savoir', apres: 'Pour le remettre en activité, il faudra indiquer de nouveau une structure et une fonction.' },
          ],
          version: agent.agent.version,
        };
      },
      executer: async ({ agent: idp }) => {
        const agent = await this.trouverAgent(idp);
        await this.retraite.retireAgent(agent.agent.matricule);
        return `C’est fait : ${nomAgent(agent)} est à la retraite.`;
      },
    }),

    action<AgentArgs>({
      nom: 'changer_carte_professionnelle',
      titre: 'Remplacer la carte professionnelle d’un agent',
      description: '',
      champs: [champAgent],
      dto: AgentArgs,
      permissions: [DROITS.modifier],
      consulte: [DROITS.lire, beneficiaires.lire],
      route: 'PATCH /agents/:matricule/card',
      libelleJournal: 'Mise à jour de la carte professionnelle d’un agent',
      fichier: { libelle: 'Nouvelle carte professionnelle', type: 'image' },
      preparer: async ({ agent: idp }) => {
        const agent = await this.trouverAgent(idp);
        return {
          titre: `Remplacer la carte professionnelle de ${nomAgent(agent)}`,
          lignes: [
            { champ: 'Agent', apres: nomAgent(agent) },
            { champ: NOMS_CHAMPS.dateNaissance, apres: enClair(jour(agent.dateNaissance)!) },
            ANCIENNE_IMAGE,
          ],
          version: agent.agent.version,
          etat: agent.agent.carteProfessionnellePath,
          carteActuelle: { type: 'agent', id: agent.agent.matricule },
        };
      },
      executer: async ({ agent: idp }, contexte) => {
        const agent = await this.trouverAgent(idp);
        const { matricule } = agent.agent;
        await this.avecImage(contexte, 'carteProfessionnelle', (carteProfessionnellePath) =>
          this.modification.updateProfessionalCard({ matricule, carteProfessionnellePath }));
        return `C’est fait : la carte professionnelle de ${nomAgent(agent)} est remplacée.`;
      },
    }),

    ...this.actionsFamille('CONJOINT'),
    ...this.actionsFamille('ENFANT'),
  ];

  /** Les trois mêmes actions pour un conjoint et pour un enfant. */
  private actionsFamille(lien: LienFamille): Outil[] {
    const { cle, le, un, dUn, route } = MEMBRES[lien];
    // Lues au moment d'agir : `outils` est construit avant que les opérations soient injectées.
    const operations = () => (lien === 'CONJOINT'
      ? { creation: this.creationConjoint, modification: this.modificationConjoint }
      : { creation: this.creationEnfant, modification: this.modificationEnfant });
    const decrire = (membre: ReadAgentFamily, agent: ReadPersonneAgent) => `${nomComplet(membre)}, ${cle} de ${nomAgent(agent)}`;
    return [
      action<AjouterMembreArgs>({
        nom: `ajouter_${cle}`,
        titre: `Ajouter ${un}`,
        description: '',
        champs: [{ ...champAgent, question: `De quel agent est-ce ${le} ?` }, ...this.champsIdentite(false)],
        dto: AjouterMembreArgs,
        permissions: [DROITS_FAMILLES.creer],
        consulte: CONSULTE_FAMILLE,
        route: `POST /agent-families/${route}`,
        libelleJournal: `Ajout ${dUn}`,
        fichier: { libelle: 'Carte sociale', type: 'image' },
        preparer: async ({ agent: idp, ...personne }) => {
          const agent = await this.trouverAgent(idp);
          const deja = (await this.familles.findByAgentMatricule(agent.agent.matricule)).find((membre) => memePersonne(membre, personne));
          const { sexe, dateNaissance } = texteIdentite(personne);
          return {
            titre: `Ajouter ${le} ${nomComplet(personne)}`,
            lignes: [
              { champ: 'Agent', apres: nomAgent(agent) },
              { champ: NOMS_CHAMPS.sexe, apres: sexe },
              { champ: NOMS_CHAMPS.dateNaissance, apres: dateNaissance },
              ...(deja
                ? [{ champ: 'À savoir', apres: `Cette personne est déjà dans la famille, comme ${MEMBRES[lienDe(deja)].cle}. Vérifiez avant de confirmer.` }]
                : []),
            ],
          };
        },
        executer: async ({ agent: idp, nom, prenom, sexe, dateNaissance }, contexte) => {
          const agent = await this.trouverAgent(idp);
          await this.avecImage(contexte, 'carteSociale', (carteSocialePath) =>
            operations().creation.execute({ agentMatricule: agent.agent.matricule, carteSocialePath, personne: { nom, prenom, sexe, dateNaissance } }));
          return `C’est fait : ${nomComplet({ nom, prenom })} est dans la famille de ${nomAgent(agent)}, avec sa carte sociale.`;
        },
      }),

      action<ModifierMembreArgs>({
        nom: `modifier_${cle}`,
        titre: `Modifier ${un}`,
        description: '',
        champs: [champMembre(lien), ...this.champsIdentite(true)],
        dto: ModifierMembreArgs,
        permissions: [DROITS_FAMILLES.modifier],
        consulte: CONSULTE_FAMILLE,
        route: `PATCH /agent-families/${route}/:id`,
        libelleJournal: `Modification ${dUn}`,
        actuels: async ({ personne }) => texteIdentite((await this.trouverMembre(String(personne), lien)).membre),
        preparer: async ({ personne, ...donnees }) => {
          const { membre, agent } = await this.trouverMembre(personne, lien);
          const [avant, apres] = [texteIdentite(membre), texteIdentite({ ...membre, ...identiteDonnee(donnees) })];
          const changes = CHAMPS_IDENTITE.filter((champ) => avant[champ] !== apres[champ]);
          if (changes.length === 0) throw dejaActuelle(Object.keys(identiteDonnee(donnees)));
          return {
            titre: `Modifier ${le} ${nomComplet(membre)}`,
            lignes: [
              { champ: 'Personne', apres: decrire(membre, agent) },
              ...changes.map((champ) => ({ champ: NOMS_CHAMPS[champ], avant: avant[champ], apres: apres[champ] })),
            ],
            version: membre.version,
          };
        },
        executer: async ({ personne, ...donnees }, _contexte, version) => {
          const { membre } = await this.trouverMembre(personne, lien);
          const change = identiteDonnee(donnees);
          await operations().modification.updatePartial(membre.id, { personne: change }, version);
          return `C’est fait : ${le} ${nomComplet({ ...membre, ...change })} est modifié.`;
        },
      }),

      action<MembreArgs>({
        nom: `changer_carte_${cle}`,
        titre: `Remplacer la carte sociale ${dUn}`,
        description: '',
        champs: [champMembre(lien)],
        dto: MembreArgs,
        permissions: [DROITS_FAMILLES.modifier],
        consulte: CONSULTE_FAMILLE,
        route: `PATCH /agent-families/${route}/:id/card`,
        libelleJournal: `Mise à jour de la carte sociale ${dUn}`,
        fichier: { libelle: 'Nouvelle carte sociale', type: 'image' },
        preparer: async ({ personne }) => {
          const { membre, agent } = await this.trouverMembre(personne, lien);
          return {
            titre: `Remplacer la carte sociale de ${nomComplet(membre)}`,
            lignes: [
              { champ: 'Personne', apres: decrire(membre, agent) },
              { champ: NOMS_CHAMPS.dateNaissance, apres: enClair(jour(membre.dateNaissance)!) },
              ANCIENNE_IMAGE,
            ],
            version: membre.version,
            etat: membre.carteSocialePath,
            carteActuelle: { type: 'famille', id: membre.id },
          };
        },
        executer: async ({ personne }, contexte) => {
          const { membre } = await this.trouverMembre(personne, lien);
          await this.avecImage(contexte, 'carteSociale', (chemin) => operations().modification.updateCarteSociale(membre.id, chemin));
          return `C’est fait : la carte sociale de ${nomComplet(membre)} est remplacée.`;
        },
      }),
    ];
  }

  /** @throws ValeurRefusee si l'IDP est celui d'un conjoint ou d'un enfant : on n'agit pas sur l'agent à sa place. */
  private async trouverAgent(idp: string): Promise<ReadPersonneAgent> {
    if (/^\d+$/.test(idp)) return this.agents.findByMatriculeWithPersonne(Number(idp));
    const { matricule, codeFamille } = await this.beneficiaires.findByIdp(idp);
    if (codeFamille !== 'AGENT') throw new ValeurRefusee({ agent: 'Cette personne n’est pas un agent. Choisissez un agent.' });
    return this.agents.findByMatriculeWithPersonne(matricule);
  }

  private async trouverMembre(idp: string, lien: LienFamille): Promise<{ membre: ReadAgentFamily; agent: ReadPersonneAgent }> {
    const { matricule } = await this.beneficiaires.findByIdp(idp);
    const membres = await this.familles.findByAgentMatricule(matricule);
    const membre = membres.find((m) => lienDe(m) === lien && buildCodeFamille(matricule, lien, m.numEnfant ?? undefined, m.numConjoint ?? undefined) === idp);
    if (!membre) throw new ValeurRefusee({ personne: `Cette personne n’est pas ${MEMBRES[lien].un}. Choisissez une autre personne.` });
    return { membre, agent: await this.agents.findByMatriculeWithPersonne(matricule) };
  }

  /** Agences et directions sont des structures : leur code désigne l'une ou l'autre. */
  private async structures() {
    const [agences, directions] = await Promise.all([this.agences.findAll(), this.directions.findAll()]);
    const liste: OptionChamp[] = [
      ...agences.map(({ codeAgence, nomAgence }) => ({ valeur: codeAgence, libelle: nommer(nomAgence, codeAgence), nom: nomAgence, pour: AGENCE })),
      ...directions.map(({ codeDirection, nom }) => ({ valeur: codeDirection, libelle: nommer(nom, codeDirection), nom, pour: DIRECTION })),
    ];
    const services: OptionChamp[] = directions.flatMap(({ codeDirection, services: siens }) =>
      siens.map(({ codeService, nom }) => ({ valeur: codeService, libelle: nommer(nom, codeService), nom, pour: codeDirection })));
    const libelle = (options: OptionChamp[], code?: string | null) => (code ? (options.find(({ valeur }) => valeur === code)?.libelle ?? code) : '');
    return {
      structures: liste,
      services,
      estDirection: (code?: string | null) => directions.some(({ codeDirection }) => codeDirection === code),
      /** Valeurs telles que l'écran les montre ; `''` si aucune. */
      decrire: (fiche: Fiche): Record<keyof Fiche, string> => ({
        ...texteIdentite(fiche),
        dateEntree: enClair(enJour(fiche.dateEntree)!),
        backOfficeFrontOffice: AFFECTATIONS[fiche.backOfficeFrontOffice],
        structureID: libelle(liste, fiche.structureID),
        codeService: libelle(services, fiche.codeService),
        fonction: fiche.fonction ?? '',
        statutPEC: STATUTS[fiche.statutPEC],
        categorieID: fiche.categorieID ?? '',
        observationMatricule: fiche.observationMatricule ?? '',
      }),
      /** Ce que la base refuserait : un agent en activité a une structure et une fonction, son service dépend de sa direction. */
      controler: ({ backOfficeFrontOffice, structureID, codeService, fonction }: Fiche): Record<string, string> => {
        if (backOfficeFrontOffice === RETRAITE) return {};
        const laquelle = backOfficeFrontOffice === AGENCE ? 'l’agence' : 'la direction';
        return {
          ...(!liste.some(({ valeur, pour }) => valeur === structureID && pour === backOfficeFrontOffice) && { structureID: `Choisissez ${laquelle}.` }),
          ...(codeService && !services.some(({ valeur, pour }) => valeur === codeService && pour === structureID) && { codeService: 'Choisissez un service de cette direction.' }),
          ...(!fonction && { fonction: 'Indiquez la fonction.' }),
        };
      },
    };
  }

  private ficheDe({ agent, nom, prenom, sexe, dateNaissance }: ReadPersonneAgent, estDirection: (code?: string | null) => boolean): Fiche {
    const { agentType, structureID, codeService, fonction, statutPEC, categorieID, observationMatricule, dateEntree } = agent;
    return {
      nom, prenom, sexe, dateNaissance, dateEntree, structureID, codeService, fonction, statutPEC, categorieID, observationMatricule,
      backOfficeFrontOffice: agentType === AgentType.AGENT_RETRAITE ? RETRAITE : estDirection(structureID) ? DIRECTION : AGENCE,
    };
  }

  /** Avec ceux des agents masqués par une demande de suppression : leur matricule reste pris. */
  private matriculesPris(): Promise<number[]> {
    return sansFiltreSuppression(async () => (await this.agents.findAll()).map(({ matricule }) => matricule));
  }

  /** Matricule libre, entrée après la naissance, et pour une modification l'affectation entière : dit sous le champ, avant la carte. */
  private async controler(connues: Valeurs): Promise<Record<string, string>> {
    const erreurs: Record<string, string> = {};
    if (connues.matricule !== undefined) {
      const saisi = String(connues.matricule).trim();
      if (!/^\d{1,9}$/.test(saisi) || Number(saisi) < 1) erreurs.matricule = 'Le matricule doit être un entier positif.';
      else if ((await this.matriculesPris()).includes(Number(saisi))) {
        const titulaire = (await this.agents.findAllAgents()).find(({ agent }) => agent.matricule === Number(saisi));
        erreurs.matricule = titulaire ? `Ce matricule est déjà celui de ${nomComplet(titulaire)}.` : 'Ce matricule est déjà pris par un agent en attente de suppression ou supprimé.';
      }
    }
    const actuel = connues.agent === undefined ? undefined : await this.trouverAgent(String(connues.agent));
    const [naissanceDonnee, entreeDonnee] = [enJour(connues.dateNaissance), enJour(connues.dateEntree)];
    const naissance = naissanceDonnee ?? enJour(actuel?.dateNaissance);
    const entree = entreeDonnee ?? enJour(actuel?.agent.dateEntree);
    if ((naissanceDonnee || entreeDonnee) && naissance && entree && entree < naissance) {
      if (entreeDonnee) erreurs.dateEntree = `Choisissez une date après la naissance, le ${enClair(naissance)}.`;
      else erreurs.dateNaissance = `Choisissez une date avant l’entrée, le ${enClair(entree)}.`;
    }
    if (actuel) Object.assign(erreurs, await this.controlerAffectation(actuel, connues as unknown as ModifierAgentArgs));
    return erreurs;
  }

  /** Seulement si l'affectation, le service ou la fonction change : une vieille fiche incomplète reste modifiable. */
  private async controlerAffectation(actuel: ReadPersonneAgent, donnees: ModifierAgentArgs): Promise<Record<string, string>> {
    const { backOfficeFrontOffice, structureID, codeService, fonction } = donnees;
    if ([backOfficeFrontOffice, structureID, codeService, fonction].every((valeur) => valeur === undefined)) return {};
    const connues = await this.structures();
    const avant = this.ficheDe(actuel, connues.estDirection);
    if (backOfficeFrontOffice === RETRAITE && avant.backOfficeFrontOffice !== RETRAITE) {
      return { backOfficeFrontOffice: 'Pour cela, demandez de mettre l’agent à la retraite.' };
    }
    const apres = appliquer(avant, donnees);
    if (apres.backOfficeFrontOffice === RETRAITE) return { backOfficeFrontOffice: 'Cet agent est à la retraite : choisissez d’abord son affectation.' };
    return connues.controler(apres);
  }

  /** Seul ce qui change vraiment est montré, puis écrit. */
  private async comparer({ agent: idp, ...donnees }: ModifierAgentArgs) {
    const [actuel, connues] = await Promise.all([this.trouverAgent(idp), this.structures()]);
    const avant = this.ficheDe(actuel, connues.estDirection);
    const apres = appliquer(avant, donnees);
    const [lu, nouveau] = [connues.decrire(avant), connues.decrire(apres)];
    const changes = CHAMPS_FICHE.filter((champ) => lu[champ] !== nouveau[champ]);
    if (changes.length === 0) throw dejaActuelle(CHAMPS_FICHE.filter((champ) => donnees[champ] !== undefined));
    refuser(await this.controler({ ...donnees, agent: idp } as unknown as Valeurs));

    const deplace = changes.includes('structureID');
    const serviceRetire = changes.includes('codeService') && !apres.codeService;
    const lignes: LigneProposition[] = changes
      .filter((champ) => champ !== 'backOfficeFrontOffice')
      .map((champ) => champ === 'structureID'
        ? { champ: NOMS_CHAMPS.backOfficeFrontOffice, avant: lu.structureID || lu.backOfficeFrontOffice, apres: nouveau.structureID }
        : { champ: NOMS_CHAMPS[champ], avant: lu[champ] || vide(champ), apres: nouveau[champ] || vide(champ) });
    if (deplace && !changes.includes('fonction')) lignes.push({ champ: 'Fonction gardée', apres: lu.fonction });
    if (serviceRetire) {
      lignes.push({
        champ: 'À savoir',
        apres: apres.backOfficeFrontOffice === AGENCE
          ? 'Une agence n’a pas de service : le service actuel sera retiré.'
          : 'Le service actuel dépend de l’ancienne direction : il sera retiré.',
      });
    }
    const change = Object.fromEntries(changes.filter((champ) => apres[champ] != null).map((champ) => [champ, apres[champ]])) as Partial<Fiche>;
    const proposition: Proposition = { titre: `Modifier l’agent ${nomAgent(actuel)}`, lignes, version: actuel.agent.version };
    return { proposition, change, actuel };
  }

  /** Enregistre l'image, puis la supprime si l'opération échoue, comme les routes de l'API. */
  private async avecImage({ fichier }: ContexteOutil, categorie: ImageCategory, operation: (chemin: string) => Promise<unknown>): Promise<void> {
    if (!fichier?.mimetype) throw new BadRequestException('L’image de la carte est obligatoire.');
    const chemin = await this.stockage.saveImage({ buffer: fichier.buffer, mimetype: fichier.mimetype }, categorie);
    try {
      await operation(chemin);
    } catch (erreur) {
      await this.stockage.deleteImage(chemin);
      throw erreur;
    }
  }
}

const ANCIENNE_IMAGE: LigneProposition = { champ: 'À savoir', apres: 'L’ancienne image sera supprimée. Elle ne se récupère pas.' };
const vide = (champ: keyof Fiche) => (FEMININS.includes(champ) ? 'Aucune' : 'Aucun');
const lienDe = ({ numConjoint }: ReadAgentFamily): LienFamille => (numConjoint == null ? 'ENFANT' : 'CONJOINT');
const trierFamille = (membres: ReadAgentFamily[]) =>
  [...membres].sort((a, b) => lienDe(a).localeCompare(lienDe(b)) || (a.numConjoint ?? a.numEnfant ?? 0) - (b.numConjoint ?? b.numEnfant ?? 0));

const identiteDonnee = (donnees: Partial<Identite>): Partial<Identite> =>
  Object.fromEntries(CHAMPS_IDENTITE.filter((champ) => donnees[champ] !== undefined).map((champ) => [champ, donnees[champ]]));

/** Un retraité n'a ni structure, ni service, ni fonction ; une agence n'a pas de service. */
const accorder = (fiche: Fiche): Fiche => ({
  ...fiche,
  ...(fiche.backOfficeFrontOffice !== DIRECTION && { codeService: null }),
  ...(fiche.backOfficeFrontOffice === RETRAITE && { structureID: null, fonction: null }),
});

/** Agent à créer : ce qui n'est pas donné vaut `null`. */
const completer = ({ matricule: _matricule, ...saisie }: CreerAgentArgs): Fiche => accorder({
  ...saisie,
  structureID: saisie.structureID || null, codeService: saisie.codeService || null, fonction: saisie.fonction || null,
  categorieID: saisie.categorieID || null, observationMatricule: saisie.observationMatricule || null,
});

/** Fiche une fois modifiée : changer d'affectation enlève la structure, changer de structure enlève le service. */
function appliquer(avant: Fiche, donnees: Partial<Fiche>): Fiche {
  const donnes = Object.fromEntries(CHAMPS_FICHE.filter((champ) => donnees[champ] !== undefined).map((champ) => [champ, donnees[champ]])) as Partial<Fiche>;
  const affectation = donnes.backOfficeFrontOffice ?? avant.backOfficeFrontOffice;
  const structureID = donnes.structureID ?? (affectation === avant.backOfficeFrontOffice ? avant.structureID : null);
  const codeService = donnes.codeService ?? (structureID === avant.structureID ? avant.codeService : null);
  // Une agence qui garde un vieux service (E41) n'est pas « changée » tant qu'on ne la déplace pas.
  const fiche = { ...avant, ...donnes, structureID, codeService };
  return structureID === avant.structureID && affectation === avant.backOfficeFrontOffice ? fiche : accorder(fiche);
}
