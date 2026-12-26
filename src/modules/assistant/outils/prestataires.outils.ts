import { BadRequestException, Injectable } from '@nestjs/common';
import { dateAujourdhuiAntananarivo } from '../../../common/date.util.js';
import { cleTexte } from '../../../common/utils/cle-texte.js';
import { FileStorageService } from '../../../infrastructure/storage/file-storage.service.js';
import { LocationRepository } from '../../location/repositories/location.repository.js';
import { PrestationRepository } from '../../prestation/repositories/prestation.repository.js';
import { ProviderCategoryRepository } from '../../provider-category/repositories/provider-category.repository.js';
import { ProviderRepository } from '../../provider/repositories/provider.repository.js';
import type { ChoixPrestations, ReadProvider } from '../../provider/types/provider.types.js';
import { UpdateProviderConventionUseCase } from '../../provider/use-cases/provider-convention.update.js';
import { SaveProviderUseCase } from '../../provider/use-cases/provider.save.js';
import { UpdateProviderUseCase } from '../../provider/use-cases/provider.update.js';
import { PERMISSIONS } from '../../securite/permissions/permission-codes.js';
import { ValeurRefusee, type Champ } from '../domain/complement.js';
import { etatConvention, NOMS_CONVENTION } from '../domain/convention.js';
import { enClair, jour } from '../domain/etat-affiche.js';
import { nommerManquants } from '../domain/limite.js';
import {
  action, consultation, entier, schema, type ContexteOutil, type LigneProposition, type Outil, type Proposition,
} from '../domain/outil.js';
import { CreerPrestataireArgs, ModifierPrestataireArgs, PrestataireArgs } from '../dtos/arguments-outils.dto.js';

const { prestataires: DROITS, prestations: DROITS_PRESTATIONS, lieux, categories } = PERMISSIONS;
const CONSULTE = [DROITS.lire, lieux.lire, categories.lire, DROITS_PRESTATIONS.lire];
const STATUTS = { PRIVE: 'Privé', PUBLIC: 'Public' } as const;
const CHAMP_FICHIER = { libelle: 'Convention signée (PDF)' };

/** Informations d'un prestataire, sans ses prestations ni sa convention PDF. */
type Fiche = Omit<ReadProvider, 'id' | 'prestations' | 'version'>;
const NOMS_CHAMPS = {
  nom: 'Nom', statut: 'Statut', categorieID: 'Catégorie', lieuID: 'Lieu', adresse: 'Adresse', nif: 'NIF', stat: 'STAT',
  dateDebutConvention: 'Début de convention', dateFinConvention: 'Fin de convention',
  echeanceRenouvellement: 'Échéance de renouvellement', echeanceResiliation: 'Échéance de résiliation', observation: 'Observation',
} as const satisfies Record<keyof Fiche, string>;
const CHAMPS_FICHE = Object.keys(NOMS_CHAMPS) as (keyof Fiche)[];

const champPrestataire = (question: string): Champ => ({ type: 'prestataire', nom: 'prestataireID', libelle: 'Prestataire', question });
const periode = (debut: Date, fin: Date) => `Du ${enClair(jour(debut)!)} au ${enClair(jour(fin)!)}`;
const enJour = (valeur: unknown) => (valeur === undefined ? undefined : jour(new Date(valeur as string | Date))!);
/** Un texte vidé à l'écran efface la valeur. */
const ouNul = (texte: string | null | undefined) => (texte === undefined ? undefined : texte || null);

/** Prestataires et conventions : les opérations sont celles de l'API, les contrôles se font avant d'afficher la carte. */
@Injectable()
export class OutilsPrestataires {
  constructor(
    private readonly prestataires: ProviderRepository,
    private readonly lieux: LocationRepository,
    private readonly categories: ProviderCategoryRepository,
    private readonly prestations: PrestationRepository,
    private readonly creation: SaveProviderUseCase,
    private readonly modification: UpdateProviderUseCase,
    private readonly convention: UpdateProviderConventionUseCase,
    private readonly stockage: FileStorageService,
  ) {}

  /** Mêmes champs pour créer et modifier. À la création, ils sont demandés par petits groupes. */
  private champs(modifier: boolean): Champ[] {
    const champ = (nom: keyof Fiche, groupe: string, reste: Omit<Champ, 'nom' | 'libelle' | 'facultatif'>, facultatif = false): Champ => ({
      nom, libelle: NOMS_CHAMPS[nom], facultatif: modifier || facultatif, ...reste,
      ...(modifier ? facultatif && { vidable: true } : { groupe }),
    });
    const parId = (elements: { id: number; nom: string }[]) => elements.map(({ id, nom }) => ({ valeur: String(id), libelle: nom }));
    return [
      champ('nom', 'Identité', { type: 'texte', question: 'Quel nom ?', longueur: 150 }),
      champ('statut', 'Identité', {
        type: 'choix', question: 'Privé ou public ?', options: async () => Object.entries(STATUTS).map(([valeur, libelle]) => ({ valeur, libelle })),
      }),
      champ('categorieID', 'Identité', { type: 'choix', question: 'Quelle catégorie ?', options: async () => parId(await this.categories.findAll()) }),
      champ('lieuID', 'Identité', { type: 'choix', question: 'Quel lieu ?', options: async () => parId(await this.lieux.findAll()) }),
      champ('nif', 'Coordonnées', { type: 'texte', question: 'Quel NIF ?' }),
      champ('stat', 'Coordonnées', { type: 'texte', question: 'Quel STAT ?' }),
      champ('adresse', 'Coordonnées', { type: 'texte', question: 'Quelle adresse ?', longueur: 255 }),
      champ('dateDebutConvention', 'Convention', { type: 'date', question: 'Début de la convention ?' }),
      champ('dateFinConvention', 'Convention', { type: 'date', question: 'Fin de la convention ?' }),
      champ('echeanceRenouvellement', 'Convention', { type: 'texte', question: 'Quelle échéance de renouvellement ?', longueur: 255 }, true),
      champ('echeanceResiliation', 'Convention', { type: 'texte', question: 'Quelle échéance de résiliation ?', longueur: 255 }, true),
      {
        type: 'liste', nom: 'prestations', libelle: 'Prestations', question: 'Quelles prestations ?', facultatif: modifier,
        ajout: DROITS_PRESTATIONS.creer,
        options: async () => (await this.prestations.findAll()).map(({ nom }) => ({ valeur: nom, libelle: nom })),
        ...(modifier
          ? {
              ecarts: {
                ajoutes: 'prestationsAjoutees', retires: 'prestationsRetirees',
                depart: async ({ prestataireID }) =>
                  prestataireID === undefined ? undefined : (await this.prestataires.findById(Number(prestataireID))).prestations.map(({ nom }) => nom),
              },
            }
          : { groupe: 'Prestations' }),
      },
      champ('observation', 'Prestations', { type: 'texte', question: 'Quelle observation ?', longueur: 1000, long: true }, true),
    ];
  }

  readonly outils: readonly Outil[] = [
    consultation<PrestataireArgs>({
      nom: 'lire_prestataire',
      titre: 'Lire la fiche d’un prestataire',
      description: 'Fiche complète d’un prestataire, pour répondre à une question : coordonnées, NIF, STAT, dates et état de la convention, prestations, observation.',
      parametres: schema({ prestataireID: entier('Identifiant donné par rechercher_prestataires.') }),
      champs: [champPrestataire('Quel prestataire ?')],
      dto: PrestataireArgs,
      permissions: [DROITS.lire, lieux.lire, categories.lire],
      executer: async ({ prestataireID }) => {
        const p = await this.prestataires.findById(prestataireID);
        const { lieuID, categorieID } = await this.decrire(p);
        return {
          id: p.id,
          nom: p.nom,
          statut: p.statut,
          categorie: categorieID,
          ville: lieuID,
          adresse: p.adresse,
          nif: p.nif,
          stat: p.stat,
          debutConvention: jour(p.dateDebutConvention),
          finConvention: jour(p.dateFinConvention),
          convention: NOMS_CONVENTION[etatConvention(p.dateFinConvention, dateAujourdhuiAntananarivo())],
          echeanceRenouvellement: p.echeanceRenouvellement,
          echeanceResiliation: p.echeanceResiliation,
          prestations: p.prestations.map(({ nom }) => nom),
          observation: p.observation,
        };
      },
    }),

    consultation<PrestataireArgs>({
      nom: 'afficher_prestataire',
      titre: 'Afficher un prestataire et sa convention',
      description: 'Affiche à l’utilisateur la fiche d’un prestataire, avec les boutons Voir et Télécharger la convention. Pour « montre », « ouvre », « la convention de ». Tu ne reçois pas le contenu.',
      parametres: schema({ prestataireID: entier('Identifiant donné par rechercher_prestataires.') }),
      champs: [champPrestataire('Quel prestataire ?')],
      dto: PrestataireArgs,
      permissions: [DROITS.lire, lieux.lire, categories.lire],
      document: ({ prestataireID }) => ({ type: 'prestataire', prestataire: prestataireID }),
      executer: async ({ prestataireID }) => ({ nom: (await this.prestataires.findById(prestataireID)).nom }),
    }),

    action<CreerPrestataireArgs>({
      nom: 'creer_prestataire',
      titre: 'Créer un prestataire',
      description: '',
      champs: this.champs(false),
      dto: CreerPrestataireArgs,
      permissions: [DROITS.creer],
      consulte: CONSULTE,
      route: 'POST /providers',
      libelleJournal: 'Création d’un prestataire',
      fichier: CHAMP_FICHIER,
      controler: (connues) => this.controler(connues),
      preparer: async ({ prestations, ...saisie }, contexte) => {
        const fiche = completer(saisie);
        const { noms, nouvelles } = await this.choisir(prestations, contexte);
        await this.exiger(fiche);
        const texte = await this.decrire(fiche);
        const convention = { champ: 'Convention', apres: periode(fiche.dateDebutConvention, fiche.dateFinConvention) };
        return {
          titre: `Créer le prestataire ${fiche.nom}`,
          lignes: [
            ...lignesDe(texte, ['statut', 'categorieID', 'lieuID', 'adresse', 'nif', 'stat']),
            convention,
            ...lignesDe(texte, ['echeanceRenouvellement', 'echeanceResiliation']),
            { champ: 'Prestations', apres: noms.join(', ') },
            ...lignesDe(texte, ['observation']),
            ...(nouvelles.length ? [{ champ: 'À savoir', apres: annoncer(nouvelles) }] : []),
          ],
        };
      },
      executer: async ({ prestations, ...saisie }, contexte) => {
        const { choix } = await this.choisir(prestations, contexte);
        const { nom } = await this.avecConvention(contexte, (chemin) => this.creation.execute({ ...completer(saisie), ...choix }, chemin));
        return `C’est fait : le prestataire ${nom} est créé, avec sa convention.`;
      },
    }),

    action<ModifierPrestataireArgs>({
      nom: 'modifier_prestataire',
      titre: 'Modifier un prestataire',
      description: '',
      champs: [champPrestataire('Quel prestataire ?'), ...this.champs(true)],
      dto: ModifierPrestataireArgs,
      permissions: [DROITS.modifier],
      consulte: CONSULTE,
      route: 'PATCH /providers/:id',
      libelleJournal: 'Modification d’un prestataire',
      controler: (connues) => this.controler(connues),
      actuels: async ({ prestataireID }) => {
        const p = await this.prestataires.findById(Number(prestataireID));
        return { ...(await this.decrire(p)), prestations: p.prestations.map(({ nom }) => nom).join(', ') };
      },
      preparer: async (demande, contexte) => (await this.comparer(demande, contexte)).proposition,
      executer: async (demande, contexte, version) => {
        const { change } = await this.comparer(demande, contexte);
        const { nom } = await this.modification.updatePartial(demande.prestataireID, change, version);
        return `C’est fait : le prestataire ${nom} est modifié.`;
      },
    }),

    action<PrestataireArgs>({
      nom: 'remplacer_convention',
      titre: 'Remplacer la convention d’un prestataire',
      description: '',
      champs: [champPrestataire('Quel prestataire ?')],
      dto: PrestataireArgs,
      permissions: [DROITS.modifier],
      consulte: [DROITS.lire, lieux.lire],
      route: 'PATCH /providers/:id/convention',
      libelleJournal: 'Mise à jour de la convention d’un prestataire',
      fichier: CHAMP_FICHIER,
      preparer: async ({ prestataireID }) => {
        const p = await this.prestataires.findById(prestataireID);
        return {
          titre: `Remplacer la convention de ${p.nom}`,
          lignes: [
            { champ: 'Convention actuelle', apres: periode(p.dateDebutConvention, p.dateFinConvention) },
            { champ: 'À savoir', apres: 'L’ancien PDF sera supprimé. Les dates ne changent pas : demandez-le à part si la période est nouvelle.' },
          ],
          version: p.version,
        };
      },
      executer: async ({ prestataireID }, contexte) => {
        const { nom } = await this.avecConvention(contexte, (chemin) => this.convention.execute(prestataireID, chemin));
        return `C’est fait : la convention de ${nom} est remplacée.`;
      },
    }),
  ];

  /** Valeurs telles que l'écran les montre ; `''` si aucune. */
  private async decrire(p: Fiche): Promise<Record<keyof Fiche, string>> {
    const [lieu, categorie] = await Promise.all([
      this.lieux.findAll().then((tous) => tous.find(({ id }) => id === p.lieuID)),
      this.categories.findAll().then((toutes) => toutes.find(({ id }) => id === p.categorieID)),
    ]);
    return {
      nom: p.nom, statut: STATUTS[p.statut], categorieID: categorie?.nom ?? '', lieuID: lieu?.nom ?? '', adresse: p.adresse, nif: p.nif, stat: p.stat,
      dateDebutConvention: enClair(jour(p.dateDebutConvention)!), dateFinConvention: enClair(jour(p.dateFinConvention)!),
      echeanceRenouvellement: p.echeanceRenouvellement ?? '', echeanceResiliation: p.echeanceResiliation ?? '', observation: p.observation ?? '',
    };
  }

  /** NIF et STAT uniques, fin après le début : ce que la base refuserait, dit sous le champ et avant la carte. */
  private async controler(connues: Partial<Record<keyof Fiche | 'prestataireID', unknown>>): Promise<Record<string, string>> {
    const erreurs: Record<string, string> = {};
    const actuel = connues.prestataireID === undefined ? undefined : await this.prestataires.findById(Number(connues.prestataireID));
    if (connues.nif !== undefined || connues.stat !== undefined) {
      const autres = (await this.prestataires.findAll()).filter(({ id }) => id !== actuel?.id);
      for (const champ of ['nif', 'stat'] as const) {
        const pris = connues[champ] !== undefined && autres.find((autre) => autre[champ] === String(connues[champ]).trim());
        if (pris) erreurs[champ] = `Ce ${NOMS_CHAMPS[champ]} est déjà celui de ${pris.nom}.`;
      }
    }
    const [debutDonne, finDonnee] = [enJour(connues.dateDebutConvention), enJour(connues.dateFinConvention)];
    const debut = debutDonne ?? enJour(actuel?.dateDebutConvention);
    const fin = finDonnee ?? enJour(actuel?.dateFinConvention);
    if ((debutDonne || finDonnee) && debut && fin && fin <= debut) {
      if (finDonnee) erreurs.dateFinConvention = `Choisissez une date après le début, le ${enClair(debut)}.`;
      else erreurs.dateDebutConvention = `Choisissez une date avant la fin, le ${enClair(fin)}.`;
    }
    return erreurs;
  }

  /** @throws ValeurRefusee si un contrôle échoue : revérifié à la confirmation, la situation a pu changer. */
  private async exiger(valeurs: Parameters<OutilsPrestataires['controler']>[0]): Promise<void> {
    const erreurs = await this.controler(valeurs);
    if (Object.keys(erreurs).length > 0) throw new ValeurRefusee(erreurs);
  }

  /**
   * Prestations désignées par leur nom ; un nom inconnu sera créé avec la fiche.
   *
   * @throws ValeurRefusee sans le droit d'ajouter une prestation.
   */
  private async choisir(demandees: readonly string[], { utilisateur }: ContexteOutil) {
    const connues = new Map((await this.prestations.findAll()).map((p) => [cleTexte(p.nom), p]));
    const parCle = new Map(demandees.map((nom) => [cleTexte(nom), nom]));
    const nouvelles = [...parCle].filter(([cle]) => !connues.has(cle)).map(([, nom]) => nom);
    const manquants = nouvelles.length ? nommerManquants([DROITS_PRESTATIONS.creer], utilisateur.permissions) : [];
    if (manquants.length > 0) {
      throw new ValeurRefusee({ prestations: `« ${nouvelles[0]} » n’est pas dans la liste. L’ajouter demande le droit « ${manquants[0]} ».` });
    }
    const existantes = [...parCle.keys()].flatMap((cle) => connues.get(cle) ?? []);
    return {
      noms: [...existantes.map(({ nom }) => nom), ...nouvelles].sort((a, b) => a.localeCompare(b, 'fr')),
      nouvelles,
      choix: { prestationIDs: existantes.map(({ id }) => id), nouvellesPrestations: nouvelles } satisfies ChoixPrestations,
    };
  }

  /** Seul ce qui change vraiment est montré, puis écrit. */
  private async comparer({ prestataireID, prestations, ...donnees }: ModifierPrestataireArgs, contexte: ContexteOutil) {
    const actuel = await this.prestataires.findById(prestataireID);
    const nouvelle: Fiche = {
      ...actuel,
      ...Object.fromEntries(CHAMPS_FICHE.filter((champ) => donnees[champ] !== undefined).map((champ) => [champ, donnees[champ]])),
      ...(donnees.echeanceRenouvellement !== undefined && { echeanceRenouvellement: ouNul(donnees.echeanceRenouvellement) }),
      ...(donnees.echeanceResiliation !== undefined && { echeanceResiliation: ouNul(donnees.echeanceResiliation) }),
      ...(donnees.observation !== undefined && { observation: ouNul(donnees.observation) }),
    };
    const [avant, apres] = await Promise.all([this.decrire(actuel), this.decrire(nouvelle)]);
    const changes = CHAMPS_FICHE.filter((champ) => avant[champ] !== apres[champ]);

    const couvertes = actuel.prestations.map(({ nom }) => nom);
    const choisies = prestations && (await this.choisir(prestations, contexte));
    const ajoutees = choisies?.noms.filter((nom) => !couvertes.includes(nom)) ?? [];
    const retirees = choisies ? couvertes.filter((nom) => !choisies.noms.includes(nom)) : [];
    const listeChange = ajoutees.length + retirees.length > 0;

    if (changes.length === 0 && !listeChange) {
      const donnes = [...CHAMPS_FICHE.filter((champ) => donnees[champ] !== undefined), ...(prestations ? ['prestations'] : [])];
      throw new ValeurRefusee(Object.fromEntries(donnes.map((champ) => [champ, 'C’est déjà la valeur actuelle.'])));
    }
    await this.exiger({ prestataireID, ...Object.fromEntries(changes.map((champ) => [champ, nouvelle[champ]])) });

    const lignes: LigneProposition[] = [
      ...changes.map((champ) => ({ champ: NOMS_CHAMPS[champ], avant: avant[champ] || 'Aucune', apres: apres[champ] || 'Aucune' })),
      ...(ajoutees.length ? [{ champ: 'Prestations ajoutées', apres: ajoutees.join(', ') }] : []),
      ...(retirees.length ? [{ champ: 'Prestations retirées', apres: retirees.join(', ') }] : []),
      ...(listeChange ? [{ champ: 'Prestations gardées', apres: couvertes.filter((nom) => !retirees.includes(nom)).join(', ') || 'Aucune' }] : []),
      {
        champ: 'À savoir',
        apres: [
          ...(choisies?.nouvelles.length ? [annoncer(choisies.nouvelles)] : []),
          'Les attestations déjà créées ne changent pas. Le PDF de la convention reste le même : il se remplace à part.',
        ].join(' '),
      },
    ];
    const proposition: Proposition = { titre: `Modifier le prestataire ${actuel.nom}`, lignes, version: actuel.version };
    const change = { ...Object.fromEntries(changes.map((champ) => [champ, nouvelle[champ]])), ...(listeChange && choisies?.choix) } as Partial<Fiche> & ChoixPrestations;
    return { proposition, change };
  }

  /** Enregistre le PDF, puis le supprime si l'opération échoue, comme la route de l'API. */
  private async avecConvention<T>({ fichier }: ContexteOutil, operation: (chemin: string) => Promise<T>): Promise<T> {
    if (!fichier) throw new BadRequestException('Le PDF de la convention est obligatoire.');
    const chemin = await this.stockage.savePdf({ buffer: fichier.buffer }, 'convention');
    try {
      return await operation(chemin);
    } catch (erreur) {
      await this.stockage.deletePdf(chemin);
      throw erreur;
    }
  }
}

/** Fiche à créer : ce qui n'est pas donné vaut `null`. */
const completer = (saisie: Omit<CreerPrestataireArgs, 'prestations'>): Fiche => ({
  ...saisie,
  echeanceRenouvellement: ouNul(saisie.echeanceRenouvellement) ?? null,
  echeanceResiliation: ouNul(saisie.echeanceResiliation) ?? null,
  observation: ouNul(saisie.observation) ?? null,
});

/** Lignes de la carte de création ; ce qui est vide n'est pas montré. */
const lignesDe = (texte: Record<keyof Fiche, string>, champs: (keyof Fiche)[]): LigneProposition[] =>
  champs.filter((champ) => texte[champ]).map((champ) => ({ champ: NOMS_CHAMPS[champ], apres: texte[champ] }));

const annoncer = (nouvelles: string[]): string =>
  `${nouvelles.map((nom) => `« ${nom} »`).join(', ')} ${nouvelles.length > 1 ? 'seront ajoutées' : 'sera ajoutée'} à la liste commune des prestations.`;
