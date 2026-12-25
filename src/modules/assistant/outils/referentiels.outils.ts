import { Injectable } from '@nestjs/common';
import { cleTexte } from '../../../common/utils/cle-texte.js';
import { CreateAgentCategoryDto } from '../../agent-category/dtos/agent-category.dto.js';
import { ReadAgentCategoryUseCase } from '../../agent-category/use-cases/agent-category.read.js';
import { SaveAgentCategoryUseCase } from '../../agent-category/use-cases/agent-category.save.js';
import { UpdateAgentCategoryUseCase } from '../../agent-category/use-cases/agent-category.update.js';
import { CreateLieuDto } from '../../location/dtos/location.dto.js';
import { ReadLieuUseCase } from '../../location/use-cases/location.read.js';
import { SaveLieuUseCase } from '../../location/use-cases/location.save.js';
import { UpdateLieuUseCase } from '../../location/use-cases/location.update.js';
import { CreateAgenceDto } from '../../organizational-structure/dtos/agence.dto.js';
import { CreateDirectionDto } from '../../organizational-structure/dtos/direction.dto.js';
import { CreateServiceDto } from '../../organizational-structure/dtos/service.dto.js';
import { ReadAllAgencesUseCase } from '../../organizational-structure/use-cases/agence.read.js';
import { CreateAgenceUseCase } from '../../organizational-structure/use-cases/agence.save.js';
import { UpdateAgenceUseCase } from '../../organizational-structure/use-cases/agence.update.js';
import { ReadAllDirectionsUseCase } from '../../organizational-structure/use-cases/direction.read.js';
import { CreateDirectionUseCase } from '../../organizational-structure/use-cases/direction.save.js';
import { UpdateDirectionUseCase } from '../../organizational-structure/use-cases/direction.update.js';
import { ReadServiceUseCase } from '../../organizational-structure/use-cases/service.read.js';
import { CreateServiceUseCase } from '../../organizational-structure/use-cases/service.save.js';
import { UpdateServiceUseCase } from '../../organizational-structure/use-cases/service.update.js';
import { CreatePrestationDto } from '../../prestation/dtos/prestation.dto.js';
import { ReadPrestationUseCase } from '../../prestation/use-cases/prestation.read.js';
import { SavePrestationUseCase } from '../../prestation/use-cases/prestation.save.js';
import { UpdatePrestationUseCase } from '../../prestation/use-cases/prestation.update.js';
import { CreateProviderCategoryDto } from '../../provider-category/dtos/provider-category.dto.js';
import { ReadProviderCategoryUseCase } from '../../provider-category/use-cases/provider-category.read.js';
import { SaveProviderCategoryUseCase } from '../../provider-category/use-cases/provider-category.save.js';
import { UpdateProviderCategoryUseCase } from '../../provider-category/use-cases/provider-category.update.js';
import { PERMISSIONS, type PermissionCode } from '../../securite/permissions/permission-codes.js';
import { ValeurRefusee, type Champ } from '../domain/complement.js';
import { action, choix, consultation, schema, type LigneProposition, type Outil } from '../domain/outil.js';
import {
  ModifierAgenceArgs, ModifierCategorieAgentArgs, ModifierCategoriePrestataireArgs, ModifierDirectionArgs, ModifierLieuArgs,
  ModifierPrestationArgs, RattacherServiceArgs, REFERENTIELS, ReferentielArgs, RenommerServiceArgs,
} from '../dtos/arguments-outils.dto.js';

/** Élément d'un référentiel, désigné par `cle` : son code, ou son nom quand il n'a pas de code. */
interface Fiche {
  cle: string;
  nom: string;
  id: number;
  version?: string;
  /** Code de la direction, pour un service. */
  direction?: string;
  /** Champs donnés au modèle quand il lit la liste. */
  lu: object;
}

type Arguments = Record<string, string>;
type Dto = new () => object;

/** Ce qui change d'un référentiel à l'autre ; le déroulement est le même pour tous. */
interface Referentiel {
  liste: (typeof REFERENTIELS)[number];
  /** Nom du paramètre qui désigne l'élément à modifier. */
  parametre: string;
  un: string;
  le: string;
  feminin?: boolean;
  droits: { lire: PermissionCode; creer: PermissionCode; modifier: PermissionCode };
  lister: () => Promise<Fiche[]>;
  /** Paramètre du nom, comme dans l'API, et son libellé. */
  nom: string;
  libelleNom: string;
  /** Noms que la base refuse comme doublons. Absent quand un code distingue les éléments. */
  doublon?: (a: string, b: string) => boolean;
  /** Paramètre du code choisi à la création, s'il y en a un. */
  code?: string;
  creation: { nom: string; dto: Dto; route: string; journal: string; executer: (a: Arguments) => Promise<unknown> };
  modification: {
    nom: string; dto: Dto; route: string; journal: string; precision?: string;
    executer: (fiche: Fiche, nouveau: string, version?: Date) => Promise<unknown>;
  };
}

const nommer = ({ cle, nom }: Fiche) => (cle === nom ? nom : `${nom} (${cle})`);
const champTexte = (nom: string, libelle: string, question: string): Champ => ({ type: 'texte', nom, libelle, question });
const sansCasse = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * Référentiels : liste, création et modification. `preparer` signale un doublon avant la
 * carte ; la base le refuse de toute façon, y compris contre un élément masqué.
 */
@Injectable()
export class OutilsReferentiels {
  constructor(
    private readonly lectureLieux: ReadLieuUseCase,
    private readonly creationLieu: SaveLieuUseCase,
    private readonly modificationLieu: UpdateLieuUseCase,
    private readonly lecturePrestations: ReadPrestationUseCase,
    private readonly creationPrestation: SavePrestationUseCase,
    private readonly modificationPrestation: UpdatePrestationUseCase,
    private readonly lectureCategoriesAgents: ReadAgentCategoryUseCase,
    private readonly creationCategorieAgent: SaveAgentCategoryUseCase,
    private readonly modificationCategorieAgent: UpdateAgentCategoryUseCase,
    private readonly lectureCategoriesPrestataires: ReadProviderCategoryUseCase,
    private readonly creationCategoriePrestataire: SaveProviderCategoryUseCase,
    private readonly modificationCategoriePrestataire: UpdateProviderCategoryUseCase,
    private readonly lectureAgences: ReadAllAgencesUseCase,
    private readonly creationAgence: CreateAgenceUseCase,
    private readonly modificationAgence: UpdateAgenceUseCase,
    private readonly lectureDirections: ReadAllDirectionsUseCase,
    private readonly creationDirection: CreateDirectionUseCase,
    private readonly modificationDirection: UpdateDirectionUseCase,
    private readonly lectureServices: ReadServiceUseCase,
    private readonly creationService: CreateServiceUseCase,
    private readonly modificationService: UpdateServiceUseCase,
  ) {}

  private readonly directions = async (): Promise<Fiche[]> =>
    (await this.lectureDirections.findAll()).map(({ codeDirection: cle, nom, version, services }) => ({
      cle, nom, id: 0, version, lu: { code: cle, nom, services: services.length },
    }));

  private readonly referentiels: readonly Referentiel[] = [
    {
      liste: 'lieux', parametre: 'lieu', un: 'un lieu', le: 'le lieu', nom: 'nom', libelleNom: 'Nom', doublon: sansCasse,
      droits: PERMISSIONS.lieux,
      lister: async () => (await this.lectureLieux.findAll()).map(({ id, nom, version }) => ({ cle: nom, nom, id, version, lu: { nom } })),
      creation: {
        nom: 'creer_lieu', dto: CreateLieuDto, route: 'POST /locations', journal: 'Création d’un lieu',
        executer: ({ nom }) => this.creationLieu.execute({ nom }),
      },
      modification: {
        nom: 'modifier_lieu', dto: ModifierLieuArgs, route: 'PATCH /locations/:id', journal: 'Modification d’un lieu',
        executer: ({ id }, nom, version) => this.modificationLieu.updatePartial(id, { nom }, version),
      },
    },
    {
      liste: 'prestations', parametre: 'prestation', un: 'une prestation', le: 'la prestation', feminin: true,
      nom: 'nom', libelleNom: 'Nom', doublon: (a, b) => cleTexte(a) === cleTexte(b), droits: PERMISSIONS.prestations,
      lister: async () => (await this.lecturePrestations.findAll()).map(({ id, nom, version, nombrePrestataires }) => ({
        cle: nom, nom, id, version, lu: { nom, nombrePrestataires },
      })),
      creation: {
        nom: 'creer_prestation', dto: CreatePrestationDto, route: 'POST /prestations', journal: 'Création d’une prestation',
        executer: ({ nom }) => this.creationPrestation.execute({ nom }),
      },
      modification: {
        nom: 'modifier_prestation', dto: ModifierPrestationArgs, route: 'PATCH /prestations/:id', journal: 'Modification d’une prestation',
        precision: 'Les attestations déjà créées gardent l’ancien nom',
        executer: ({ id }, nom, version) => this.modificationPrestation.updatePartial(id, { nom }, version),
      },
    },
    {
      liste: 'categories_agents', parametre: 'categorieAgent', un: 'une catégorie d’agent', le: 'la catégorie d’agent', feminin: true,
      nom: 'codeCategory', libelleNom: 'Code', doublon: (a, b) => a === b, droits: PERMISSIONS.categories,
      lister: async () => (await this.lectureCategoriesAgents.findAll()).map(({ id, codeCategory: nom, version }) => ({
        cle: nom, nom, id, version, lu: { code: nom },
      })),
      creation: {
        nom: 'creer_categorie_agent', dto: CreateAgentCategoryDto, route: 'POST /agent-categories', journal: 'Création d’une catégorie d’agent',
        executer: ({ codeCategory }) => this.creationCategorieAgent.execute({ codeCategory }),
      },
      modification: {
        nom: 'modifier_categorie_agent', dto: ModifierCategorieAgentArgs, route: 'PATCH /agent-categories/:id', journal: 'Modification d’une catégorie d’agent',
        executer: ({ id }, codeCategory, version) => this.modificationCategorieAgent.updatePartial(id, { codeCategory }, version),
      },
    },
    {
      liste: 'categories_prestataires', parametre: 'categoriePrestataire', un: 'une catégorie de prestataire',
      le: 'la catégorie de prestataire', feminin: true, nom: 'nom', libelleNom: 'Nom', doublon: sansCasse, droits: PERMISSIONS.categories,
      lister: async () => (await this.lectureCategoriesPrestataires.findAll()).map(({ id, nom, version }) => ({ cle: nom, nom, id, version, lu: { nom } })),
      creation: {
        nom: 'creer_categorie_prestataire', dto: CreateProviderCategoryDto, route: 'POST /provider-categories', journal: 'Création d’une catégorie de prestataire',
        executer: ({ nom }) => this.creationCategoriePrestataire.execute({ nom }),
      },
      modification: {
        nom: 'modifier_categorie_prestataire', dto: ModifierCategoriePrestataireArgs, route: 'PATCH /provider-categories/:id',
        journal: 'Modification d’une catégorie de prestataire',
        executer: ({ id }, nom, version) => this.modificationCategoriePrestataire.updatePartial(id, { nom }, version),
      },
    },
    {
      liste: 'agences', parametre: 'agence', un: 'une agence', le: 'l’agence', feminin: true,
      code: 'codeAgence', nom: 'nomAgence', libelleNom: 'Nom', droits: PERMISSIONS.structures,
      lister: async () => (await this.lectureAgences.findAll()).map(({ codeAgence: cle, nomAgence: nom, version }) => ({
        cle, nom, id: 0, version, lu: { code: cle, nom },
      })),
      creation: {
        nom: 'creer_agence', dto: CreateAgenceDto, route: 'POST /organizational-structures/agencies', journal: 'Création d’une agence',
        executer: ({ codeAgence, nomAgence }) => this.creationAgence.execute({ codeAgence, nomAgence }),
      },
      modification: {
        nom: 'modifier_agence', dto: ModifierAgenceArgs, route: 'PATCH /organizational-structures/agencies/:code', journal: 'Modification d’une agence',
        executer: ({ cle: codeAgence }, nomAgence, version) => this.modificationAgence.execute({ codeAgence, nomAgence }, version),
      },
    },
    {
      liste: 'directions', parametre: 'direction', un: 'une direction', le: 'la direction', feminin: true,
      code: 'codeDirection', nom: 'nomDirection', libelleNom: 'Nom', droits: PERMISSIONS.structures, lister: this.directions,
      creation: {
        nom: 'creer_direction', dto: CreateDirectionDto, route: 'POST /organizational-structures/directions', journal: 'Création d’une direction',
        executer: ({ codeDirection, nomDirection }) => this.creationDirection.execute({ codeDirection, nomDirection }),
      },
      modification: {
        nom: 'modifier_direction', dto: ModifierDirectionArgs, route: 'PATCH /organizational-structures/directions/:code', journal: 'Modification d’une direction',
        executer: ({ cle: codeDirection }, nomDirection, version) => this.modificationDirection.execute({ codeDirection, nomDirection }, version),
      },
    },
    {
      liste: 'services', parametre: 'service', un: 'un service', le: 'le service',
      code: 'codeService', nom: 'nomService', libelleNom: 'Nom', droits: PERMISSIONS.structures,
      lister: async () => (await this.lectureServices.findAll()).map(({ codeService: cle, nom, codeDirection: direction, version }) => ({
        cle, nom, id: 0, version, direction, lu: { code: cle, nom, direction },
      })),
      creation: {
        nom: 'creer_service', dto: CreateServiceDto, route: 'POST /organizational-structures/services', journal: 'Création d’un service',
        executer: ({ codeService, nomService, codeDirection }) => this.creationService.execute({ codeService, nomService, codeDirection }),
      },
      modification: {
        nom: 'renommer_service', dto: RenommerServiceArgs, route: 'PATCH /organizational-structures/services/:code/name', journal: 'Renommage d’un service',
        executer: ({ cle: codeService }, nomService, version) => this.modificationService.updateNom({ codeService, nomService }, version),
      },
    },
  ];

  readonly outils: readonly Outil[] = [
    consultation<ReferentielArgs>({
      nom: 'lister_referentiel',
      titre: 'Voir une liste de référence',
      description: 'Liste complète des lieux, prestations, catégories, agences, directions ou services, avec leurs codes.',
      parametres: schema({ liste: choix(REFERENTIELS, 'Liste à lire.') }),
      champs: [{
        type: 'choix', nom: 'liste', libelle: 'Liste', question: 'Quelle liste ?',
        options: async () => [
          { valeur: 'lieux', libelle: 'Lieux' }, { valeur: 'prestations', libelle: 'Prestations' },
          { valeur: 'categories_agents', libelle: 'Catégories d’agents' },
          { valeur: 'categories_prestataires', libelle: 'Catégories de prestataires' },
          { valeur: 'agences', libelle: 'Agences' }, { valeur: 'directions', libelle: 'Directions' }, { valeur: 'services', libelle: 'Services' },
        ],
      }],
      dto: ReferentielArgs,
      permissions: [],
      droitsSelon: ({ liste }) => [this.trouver(liste).droits.lire],
      executer: async ({ liste }) => {
        const fiches = await this.trouver(liste).lister();
        return { total: fiches.length, listeComplete: true, elements: fiches.map(({ lu }) => lu) };
      },
    }),
    ...this.referentiels.flatMap((referentiel) => [this.creer(referentiel), this.modifier(referentiel)]),
    this.rattacher(),
  ];

  private trouver(liste: string): Referentiel {
    return this.referentiels.find((referentiel) => referentiel.liste === liste)!;
  }

  private champListe({ parametre, le, lister }: Pick<Referentiel, 'parametre' | 'le' | 'lister'>, question: string): Champ {
    const libelle = le.replace(/^(l’|le |la )/, '');
    return {
      type: 'choix', nom: parametre, libelle: libelle.charAt(0).toUpperCase() + libelle.slice(1), question,
      options: async () => (await lister()).map((fiche) => ({ valeur: fiche.cle, libelle: nommer(fiche), nom: fiche.nom })),
    };
  }

  private creer(referentiel: Referentiel): Outil {
    const { un, le, feminin, droits, code, nom, libelleNom, lister, liste, doublon, creation } = referentiel;
    const service = liste === 'services';
    return action<Arguments>({
      nom: creation.nom,
      titre: `Ajouter ${un}`,
      description: '',
      champs: [
        ...(code ? [champTexte(code, 'Code', 'Quel code ? Il doit être unique et ne change plus ensuite.')] : []),
        champTexte(nom, libelleNom, libelleNom === 'Code' ? 'Quel code ?' : 'Quel nom ?'),
        ...(service ? [this.champListe({ parametre: 'codeDirection', le: 'la direction', lister: this.directions }, 'Dans quelle direction ?')] : []),
      ],
      dto: creation.dto as new () => Arguments,
      permissions: [droits.creer],
      consulte: [droits.lire],
      route: creation.route,
      libelleJournal: creation.journal,
      preparer: async (args) => {
        const existants = await lister();
        // Une agence et une direction ne peuvent pas partager un code : la base les range ensemble.
        const codes = code && !service ? [...(await this.trouver('agences').lister()), ...(await this.directions())] : existants;
        if (code && codes.some(({ cle }) => cle === args[code])) {
          throw new ValeurRefusee({ [code]: `Le code « ${args[code]} » est déjà utilisé.` });
        }
        refuserDoublon(existants, args[nom], nom, doublon);
        const lignes: LigneProposition[] = [...(code ? [{ champ: 'Code', apres: args[code] }] : []), { champ: libelleNom, apres: args[nom] }];
        if (service) lignes.push({ champ: 'Direction', apres: await this.nommerDirection(args.codeDirection) });
        return { titre: `Ajouter ${un}`, lignes };
      },
      executer: async (args) => {
        await creation.executer(args);
        return `C’est fait : ${le} « ${args[nom]} » est ajouté${feminin ? 'e' : ''}.`;
      },
    });
  }

  private modifier(referentiel: Referentiel): Outil {
    const { un, le, droits, nom, libelleNom, lister, parametre, doublon, modification } = referentiel;
    return action<Arguments>({
      nom: modification.nom,
      titre: `Renommer ${un}`,
      description: '',
      champs: [
        this.champListe(referentiel, `Renommer ${le.startsWith('le ') ? 'quel' : 'quelle'} ${le.replace(/^(l’|le |la )/, '')} ?`),
        champTexte(nom, `Nouveau ${libelleNom.toLowerCase()}`, `Quel nouveau ${libelleNom.toLowerCase()} ?`),
      ],
      dto: modification.dto as new () => Arguments,
      permissions: [droits.modifier],
      consulte: [droits.lire],
      route: modification.route,
      libelleJournal: modification.journal,
      preparer: async (args) => {
        const existants = await lister();
        const fiche = designer(existants, args[parametre], parametre);
        if (fiche.nom === args[nom]) throw new ValeurRefusee({ [nom]: `C’est déjà le ${libelleNom.toLowerCase()} actuel.` });
        refuserDoublon(existants.filter((autre) => autre !== fiche), args[nom], nom, doublon);
        return {
          titre: `Renommer ${le} « ${nommer(fiche)} »`,
          lignes: [
            { champ: libelleNom, avant: fiche.nom, apres: args[nom] },
            ...(modification.precision ? [{ champ: 'À savoir', apres: modification.precision }] : []),
          ],
          version: fiche.version,
        };
      },
      executer: async (args, _contexte, version) => {
        const fiche = designer(await lister(), args[parametre], parametre);
        await modification.executer(fiche, args[nom], version);
        return `C’est fait : ${le} « ${fiche.nom} » s’appelle maintenant « ${args[nom]} ».`;
      },
    });
  }

  private rattacher(): Outil {
    const services = this.trouver('services');
    return action<RattacherServiceArgs>({
      nom: 'rattacher_service',
      titre: 'Rattacher un service à une autre direction',
      description: '',
      champs: [
        this.champListe(services, 'Quel service ?'),
        this.champListe({ parametre: 'codeDirection', le: 'la direction', lister: this.directions }, 'À quelle direction ?'),
      ],
      dto: RattacherServiceArgs,
      permissions: [PERMISSIONS.structures.modifier],
      consulte: [PERMISSIONS.structures.lire],
      route: 'PATCH /organizational-structures/services/:code/direction',
      libelleJournal: 'Rattachement d’un service à une direction',
      preparer: async ({ service, codeDirection }) => {
        const fiche = designer(await services.lister(), service, 'service');
        if (fiche.direction === codeDirection) throw new ValeurRefusee({ codeDirection: 'Le service est déjà dans cette direction.' });
        return {
          titre: `Rattacher le service « ${nommer(fiche)} »`,
          lignes: [
            { champ: 'Direction', avant: await this.nommerDirection(fiche.direction!), apres: await this.nommerDirection(codeDirection) },
            { champ: 'À savoir', apres: 'Les agents du service changent aussi de direction' },
          ],
          version: fiche.version,
        };
      },
      executer: async ({ service: codeService, codeDirection }, _contexte, version) => {
        await this.modificationService.updateCodeDirection({ codeService, codeDirection }, version);
        return `C’est fait : le service et ses agents sont rattachés à la direction « ${await this.nommerDirection(codeDirection)} ».`;
      },
    });
  }

  /** Une direction masquée par une demande de suppression n'a plus que son code. */
  private async nommerDirection(code: string): Promise<string> {
    const direction = (await this.directions()).find(({ cle }) => cle === code);
    return direction ? nommer(direction) : code;
  }
}

function designer(fiches: readonly Fiche[], cle: string, parametre: string): Fiche {
  const fiche = fiches.find((connue) => connue.cle === cle);
  if (!fiche) throw new ValeurRefusee({ [parametre]: `« ${cle} » n’existe plus : choisissez dans la liste.` });
  return fiche;
}

function refuserDoublon(existants: readonly Fiche[], saisi: string, parametre: string, doublon: Referentiel['doublon']): void {
  const semblable = doublon && existants.find(({ nom }) => doublon(nom, saisi));
  if (semblable) throw new ValeurRefusee({ [parametre]: `« ${semblable.nom} » existe déjà.` });
}
