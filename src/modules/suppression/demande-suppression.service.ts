import { Injectable, Logger, Optional } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import {
  RoleElementSuppression,
  StatutDemandeSuppression,
  SuppressionStatut,
} from '../../generated/prisma/enums.js';
import { env } from '../../common/settings/env.validator.js';
import { sansFiltreSuppression } from '../../infrastructure/prisma/extension/soft-delete.extension.js';
import { PrismaService } from '../../infrastructure/prisma/prisma.service.js';
import { FileStorageService } from '../../infrastructure/storage/file-storage.service.js';
import { NotificationService } from '../notification/notification.service.js';
import type { TypeNotification } from '../notification/notification.registry.js';
import {
  cleDe,
  GRAPHE_SUPPRESSION,
  RACINES_SUPPRESSION,
  type Lien,
  type RacineSuppression,
  type Ligne,
  type ModeleSuppression,
} from './domain/graphe-suppression.js';
import {
  DecisionInterditeError,
  DejaEnDemandeError,
  DemandeDejaTraiteeError,
  DemandeIntrouvableError,
  DemandePerimeeError,
  EncoreUtiliseError,
  FillesActivesError,
  LigneIntrouvableError,
  MotifObligatoireError,
} from './domain/suppression.errors.js';

/** Une ligne de l'arbre d'une demande. */
export interface ElementArbre {
  modele: ModeleSuppression;
  identifiant: string;
  role: RoleElementSuppression;
  /** `modele:identifiant` du parent, nul pour la racine. */
  parent: string | null;
  type: string;
  libelle: string;
}

/** Données de création d'une demande de suppression. */
export interface NouvelleDemande {
  modele: ModeleSuppression;
  identifiant: string;
  /** Entraîner aussi les lignes filles ; vrai par défaut. */
  avecFilles?: boolean;
  motif: string;
  demandeurId: number;
}

type Client = Prisma.TransactionClient;

/** Les opérations communes aux 15 modèles, pour un accès par nom de modèle. */
interface DelegueSuppression {
  findFirst(args: object): Promise<Ligne | null>;
  findMany(args: object): Promise<Ligne[]>;
  updateMany(args: object): Promise<{ count: number }>;
}

/** Délégué Prisma d'un modèle, à partir de son nom. */
const delegue = (client: Client, modele: string): DelegueSuppression =>
  (client as unknown as Record<string, DelegueSuppression>)[modele];

/** Clé `modele:identifiant` d'un élément de l'arbre. */
const cleElement = (modele: string, identifiant: string) =>
  `${modele}:${identifiant}`;

/** Délais des transactions des demandes, issus de la configuration. */
const OPTIONS_TRANSACTION = {
  maxWait: env.TRANSACTION_MAX_WAIT,
  timeout: env.TRANSACTION_TIMEOUT,
};

/** Auteur et décideur de la demande, réduits à leur identifiant et leur nom. */
const INCLURE_ACTEURS = {
  demandeePar: { select: { id: true, nom: true } },
  decideePar: { select: { id: true, nom: true } },
} as const;

/** Filtre et pagination de la liste des demandes. */
export interface FiltreDemandes {
  statut?: StatutDemandeSuppression;
  page: number;
  taille: number;
}

/** Type de notification enregistré pour chaque issue d'une demande. */
const NOTIFICATION_DE_DECISION: Record<StatutDemandeSuppression, TypeNotification> = {
  [StatutDemandeSuppression.APPROUVEE]: 'SUPPRESSION_APPROUVEE',
  [StatutDemandeSuppression.REJETEE]: 'SUPPRESSION_REJETEE',
  [StatutDemandeSuppression.ANNULEE]: 'SUPPRESSION_ANNULEE',
  // Jamais produit par une décision.
  [StatutDemandeSuppression.EN_ATTENTE]: 'SUPPRESSION_DEMANDEE',
};

/**
 * Cycle de vie des demandes de suppression : une demande couvre une racine,
 * ses tables de regroupement et, sur choix, ses filles ; elle est approuvée,
 * rejetée ou annulée en une seule fois pour toutes ses lignes.
 */
@Injectable()
export class DemandeSuppressionService {
  private readonly logger = new Logger(DemandeSuppressionService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly stockage?: FileStorageService,
    @Optional() private readonly notifications?: NotificationService,
  ) {}

  /**
   * Traduit l'identifiant connu de l'interface (matricule, code…) en clé de
   * la ligne. Une ligne absente ou supprimée est introuvable.
   *
   * @param ressource - Type d'élément visé.
   * @param identifiant - Identifiant connu de l'interface.
   * @throws LigneIntrouvableError si la ligne n'existe pas ou est supprimée.
   */
  resoudreRacine(
    ressource: RacineSuppression,
    identifiant: string,
  ): Promise<{ modele: ModeleSuppression; identifiant: string }> {
    const racine = RACINES_SUPPRESSION[ressource];
    const definition = GRAPHE_SUPPRESSION[racine.modele];
    return sansFiltreSuppression(async () => {
      const valeur = racine.numerique ? Number(identifiant) : identifiant;
      const ligne =
        racine.numerique && !Number.isInteger(valeur)
          ? null
          : await delegue(
              this.prisma as unknown as Client,
              racine.modele,
            ).findFirst({
              where: { [racine.champ]: valeur },
            });
      if (!ligne || ligne.suppressionStatut === SuppressionStatut.REJETE) {
        throw new LigneIntrouvableError(definition.type, identifiant);
      }
      return {
        modele: racine.modele,
        identifiant: String(ligne[definition.cle]),
      };
    });
  }

  /** Demandes, les plus récentes d'abord. */
  async lister({ statut, page, taille }: FiltreDemandes) {
    const where = statut ? { statut } : {};
    const [total, demandes] = await Promise.all([
      this.prisma.demandeSuppression.count({ where }),
      this.prisma.demandeSuppression.findMany({
        where,
        orderBy: { demandeeLe: 'desc' },
        skip: (page - 1) * taille,
        take: taille,
        include: {
          ...INCLURE_ACTEURS,
          _count: { select: { elements: true } },
        },
      }),
    ]);
    return { total, page, taille, demandes };
  }

  /**
   * Une demande avec tout son arbre.
   *
   * @throws DemandeIntrouvableError si la demande n'existe pas.
   */
  async detail(demandeId: number) {
    const demande = await this.prisma.demandeSuppression.findUnique({
      where: { id: demandeId },
      include: { ...INCLURE_ACTEURS, elements: { orderBy: { id: 'asc' } } },
    });
    if (!demande) throw new DemandeIntrouvableError(demandeId);
    return demande;
  }

  /** Lignes qu'entraînerait une demande, sans rien écrire. */
  apercu(
    modele: ModeleSuppression,
    identifiant: string,
    avecFilles = true,
  ): Promise<ElementArbre[]> {
    return sansFiltreSuppression(() =>
      this.construireArbre(
        this.prisma as unknown as Client,
        modele,
        identifiant,
        avecFilles,
      ),
    );
  }

  /**
   * Crée la demande et passe toutes ses lignes en attente de suppression, dans une
   * transaction ; enregistre la notification `SUPPRESSION_DEMANDEE`.
   *
   * @param entree - Racine visée, choix des filles, motif et demandeur.
   * @throws MotifObligatoireError si le motif est vide.
   * @throws LigneIntrouvableError si la racine n'existe pas ou est supprimée.
   * @throws DejaEnDemandeError si une ligne de l'arbre est déjà en demande.
   * @throws FillesActivesError si des filles existent et ne sont pas incluses.
   * @throws EncoreUtiliseError si des lignes à déplacer d'abord y sont rattachées.
   */
  async demander(entree: NouvelleDemande) {
    const motif = entree.motif?.trim();
    const avecFilles = entree.avecFilles ?? true;
    if (!motif) throw new MotifObligatoireError();

    try {
      const resultat = await this.prisma.$transaction(
        (tx) =>
          sansFiltreSuppression(async () => {
            const client = tx as Client;
            const arbre = await this.construireArbre(
              client,
              entree.modele,
              entree.identifiant,
              avecFilles,
            );
            const racine = arbre[0];
            const demande = await client.demandeSuppression.create({
              data: {
                racineModele: racine.modele,
                racineIdentifiant: racine.identifiant,
                racineLibelle: racine.libelle,
                avecFilles,
                motif,
                demandeeParId: entree.demandeurId,
                elements: {
                  create: arbre.map(
                    ({ modele, identifiant, role, parent, libelle }) => ({
                      modele,
                      identifiant,
                      role,
                      parent,
                      libelle,
                    }),
                  ),
                },
              },
              include: { elements: true },
            });
            for (const element of arbre) {
              await this.changerStatut(
                client,
                element,
                null,
                SuppressionStatut.EN_ATTENTE,
                () =>
                  new DejaEnDemandeError(element.type, element.libelle, null),
              );
            }
            await this.notifications?.enregistrer(
              {
                type: 'SUPPRESSION_DEMANDEE',
                acteurId: entree.demandeurId,
                ressourceId: String(demande.id),
                libelle: racine.libelle,
                payload: { motif, avecFilles, elements: arbre.length },
              },
              client,
            );
            return demande;
          }),
        OPTIONS_TRANSACTION,
      );
      this.notifications?.publier();
      return resultat;
    } catch (erreur) {
      // Course entre deux demandes : l'index unique partiel tranche.
      if (
        erreur instanceof Prisma.PrismaClientKnownRequestError &&
        erreur.code === 'P2002'
      ) {
        throw new DejaEnDemandeError(
          entree.modele,
          `${entree.modele} ${entree.identifiant}`,
          null,
        );
      }
      throw erreur;
    }
  }

  /**
   * Supprime toutes les lignes de la demande. Le demandeur ne peut pas approuver.
   * Détache les références facultatives, puis efface les fichiers liés une fois la
   * transaction validée.
   *
   * @param demandeId - Identifiant de la demande.
   * @param acteurId - Utilisateur qui décide.
   * @param commentaire - Commentaire facultatif de la décision.
   * @throws DecisionInterditeError si l'acteur est le demandeur.
   * @throws DemandePerimeeError si de nouvelles lignes dépendantes sont apparues.
   * @throws EncoreUtiliseError si des lignes à déplacer d'abord y sont rattachées.
   */
  async approuver(demandeId: number, acteurId: number, commentaire?: string) {
    const fichiers: string[] = [];
    const resultat = await this.decider(
      demandeId,
      acteurId,
      async (client, demande) => {
        if (demande.demandeeParId === acteurId) {
          throw new DecisionInterditeError(
            'Vous ne pouvez pas approuver votre propre demande de suppression.',
          );
        }
        const nouvelles = await this.nouvellesDependances(client, demande);
        if (nouvelles.length > 0) {
          throw new DemandePerimeeError(demandeId, nouvelles);
        }
        for (const element of demande.elements) {
          fichiers.push(...(await this.fichiersDe(client, element)));
          await this.detacher(client, element.modele, element.identifiant);
          await this.changerStatut(
            client,
            element,
            SuppressionStatut.EN_ATTENTE,
            SuppressionStatut.REJETE,
            () => new DemandePerimeeError(demandeId, [element.libelle]),
          );
        }
        return { statut: StatutDemandeSuppression.APPROUVEE, commentaire };
      },
    );
    await this.effacerFichiers(fichiers);
    return resultat;
  }

  /**
   * Refuse la demande : toutes ses lignes redeviennent actives.
   *
   * @throws DecisionInterditeError si l'acteur est le demandeur (il doit annuler).
   */
  rejeter(demandeId: number, acteurId: number, commentaire?: string) {
    return this.decider(demandeId, acteurId, async (client, demande) => {
      if (demande.demandeeParId === acteurId) {
        throw new DecisionInterditeError(
          'Annulez votre propre demande au lieu de la rejeter.',
        );
      }
      await this.reactiver(client, demande);
      return { statut: StatutDemandeSuppression.REJETEE, commentaire };
    });
  }

  /**
   * Retire la demande : réservé à son auteur. Toutes ses lignes redeviennent actives.
   *
   * @throws DecisionInterditeError si l'acteur n'est pas le demandeur.
   */
  annuler(demandeId: number, acteurId: number) {
    return this.decider(demandeId, acteurId, async (client, demande) => {
      if (demande.demandeeParId !== acteurId) {
        throw new DecisionInterditeError(
          'Seul l’auteur de la demande peut l’annuler.',
        );
      }
      await this.reactiver(client, demande);
      return { statut: StatutDemandeSuppression.ANNULEE };
    });
  }

  // ---------------------------------------------------------------------------

  /** Chemins des fichiers stockés de l'élément, à effacer après l'approbation. */
  private async fichiersDe(
    client: Client,
    element: { modele: string; identifiant: string },
  ): Promise<string[]> {
    const modele = element.modele as ModeleSuppression;
    const definition = GRAPHE_SUPPRESSION[modele];
    if (!definition.fichiers) return [];
    const ligne = await this.charger(
      client,
      modele,
      cleDe(modele, element.identifiant),
    );
    return ligne
      ? definition.fichiers(ligne).filter((f): f is string => Boolean(f))
      : [];
  }

  /**
   * Après validation seulement : un échec laisse un fichier orphelin, jamais
   * une ligne active sans son fichier.
   */
  private async effacerFichiers(fichiers: string[]): Promise<void> {
    if (!this.stockage) return;
    for (const fichier of fichiers) {
      try {
        await this.stockage.deletePdf(fichier);
      } catch (erreur) {
        this.logger.warn(`Fichier non effacé (${fichier}) : ${String(erreur)}`);
      }
    }
  }

  /**
   * Charge la demande en attente, applique `regle`, puis clôt la demande et
   * enregistre la notification de la décision, dans une transaction.
   *
   * @throws DemandeIntrouvableError si la demande n'existe pas.
   * @throws DemandeDejaTraiteeError si elle n'est plus en attente.
   */
  private async decider(
    demandeId: number,
    acteurId: number,
    regle: (
      client: Client,
      demande: DemandeChargee,
    ) => Promise<{ statut: StatutDemandeSuppression; commentaire?: string }>,
  ) {
    const resultat = await this.prisma.$transaction(
      (tx) =>
        sansFiltreSuppression(async () => {
          const client = tx as Client;
          const demande = (await client.demandeSuppression.findUnique({
            where: { id: demandeId },
            include: { elements: { where: { active: true } } },
          })) as DemandeChargee | null;
          if (!demande) throw new DemandeIntrouvableError(demandeId);
          if (demande.statut !== StatutDemandeSuppression.EN_ATTENTE) {
            throw new DemandeDejaTraiteeError(demandeId, demande.statut);
          }

          const { statut, commentaire } = await regle(client, demande);

          await client.elementDemandeSuppression.updateMany({
            where: { demandeId },
            data: { active: false },
          });
          const { count } = await client.demandeSuppression.updateMany({
            where: {
              id: demandeId,
              statut: StatutDemandeSuppression.EN_ATTENTE,
            },
            data: {
              statut,
              decideeParId: acteurId,
              decideeLe: new Date(),
              commentaireDecision: commentaire?.trim() || null,
            },
          });
          if (count !== 1) throw new DemandeDejaTraiteeError(demandeId, statut);
          await this.notifications?.enregistrer(
            {
              type: NOTIFICATION_DE_DECISION[statut],
              acteurId,
              ressourceId: String(demandeId),
              libelle: demande.racineLibelle,
              // Le demandeur est informé de la décision ; une annulation
              // prévient les approbateurs (catégorie PERMISSION du registre).
              cibles: [demande.demandeeParId],
              payload: commentaire?.trim() ? { commentaire: commentaire.trim() } : {},
            },
            client,
          );
          return client.demandeSuppression.findUniqueOrThrow({
            where: { id: demandeId },
            include: { elements: true },
          });
        }),
      OPTIONS_TRANSACTION,
    );
    this.notifications?.publier();
    return resultat;
  }

  /** Remet actives toutes les lignes en attente de la demande. */
  private async reactiver(client: Client, demande: DemandeChargee) {
    for (const element of demande.elements) {
      await this.changerStatut(
        client,
        element,
        SuppressionStatut.EN_ATTENTE,
        null,
        () => new DemandePerimeeError(demande.id, [element.libelle]),
      );
    }
  }

  /**
   * Parcourt la racine, ses regroupements et (si demandé) ses filles. Les
   * lignes déjà supprimées sont ignorées ; une ligne déjà en demande bloque.
   */
  private async construireArbre(
    client: Client,
    modele: ModeleSuppression,
    identifiant: string,
    avecFilles: boolean,
  ): Promise<ElementArbre[]> {
    const racine = await this.charger(
      client,
      modele,
      cleDe(modele, identifiant),
    );
    if (!racine || racine.suppressionStatut === SuppressionStatut.REJETE) {
      throw new LigneIntrouvableError(
        GRAPHE_SUPPRESSION[modele].type,
        identifiant,
      );
    }

    const elements = new Map<string, ElementArbre>();
    const bloquantes: { modele: string; type: string; libelle: string }[] = [];

    const ajouter = async (
      ligne: Ligne,
      modeleLigne: ModeleSuppression,
      role: RoleElementSuppression,
      parent: string | null,
    ): Promise<void> => {
      const definition = GRAPHE_SUPPRESSION[modeleLigne];
      const id = String(ligne[definition.cle]);
      const cle = cleElement(modeleLigne, id);
      if (elements.has(cle)) return;

      const element: ElementArbre = {
        modele: modeleLigne,
        identifiant: id,
        role,
        parent,
        type: definition.type,
        libelle: definition.libelle(ligne).slice(0, 255),
      };
      if (ligne.suppressionStatut === SuppressionStatut.EN_ATTENTE) {
        throw new DejaEnDemandeError(
          definition.type,
          `${definition.type} « ${element.libelle} »`,
          await this.demandeActiveDe(client, modeleLigne, id),
        );
      }
      elements.set(cle, element);

      for (const lien of definition.regroupements ?? []) {
        for (const lie of await this.lies(client, lien, ligne)) {
          await ajouter(
            lie,
            lien.modele,
            RoleElementSuppression.REGROUPEMENT,
            cle,
          );
        }
      }
      await this.refuserSiUtilisee(client, modeleLigne, ligne);
      for (const lien of definition.filles ?? []) {
        const lies = await this.lies(client, lien, ligne);
        if (definition.fillesBloquantes && lies.length > 0) {
          const fille = GRAPHE_SUPPRESSION[lien.modele];
          throw new EncoreUtiliseError(
            definition.type,
            element.libelle,
            lies.map((l) => ({ modele: lien.modele, type: fille.type, libelle: fille.libelle(l) })),
            definition.fillesBloquantes.conseil,
          );
        }
        for (const lie of lies) {
          if (avecFilles) {
            await ajouter(lie, lien.modele, RoleElementSuppression.FILLE, cle);
          } else {
            const fille = GRAPHE_SUPPRESSION[lien.modele];
            bloquantes.push({
              modele: lien.modele,
              type: fille.type,
              libelle: fille.libelle(lie),
            });
          }
        }
      }
    };

    await ajouter(racine, modele, RoleElementSuppression.RACINE, null);
    if (bloquantes.length > 0) {
      throw new FillesActivesError(GRAPHE_SUPPRESSION[modele].type, bloquantes);
    }
    return [...elements.values()];
  }

  /**
   * Refuse si des lignes bloquantes sont encore rattachées : à la demande, et à
   * l'approbation pour les demandes faites avant ce contrôle.
   *
   * @throws EncoreUtiliseError avec les lignes à déplacer.
   */
  private async refuserSiUtilisee(
    client: Client,
    modele: ModeleSuppression,
    ligne: Ligne,
  ): Promise<void> {
    const definition = GRAPHE_SUPPRESSION[modele];
    for (const lien of definition.bloquants ?? []) {
      const lies = await this.lies(client, lien, ligne);
      if (lies.length === 0) continue;
      const { type, libelle } = GRAPHE_SUPPRESSION[lien.modele];
      throw new EncoreUtiliseError(
        definition.type,
        definition.libelle(ligne),
        lies.map((l) => ({ modele: lien.modele, type, libelle: libelle(l) })),
        lien.conseil,
      );
    }
  }

  /** Lignes liées non supprimées (actives ou en attente). */
  private lies(client: Client, lien: Lien, ligne: Ligne): Promise<Ligne[]> {
    return delegue(client, lien.modele).findMany({
      where: {
        AND: [
          lien.ou(ligne),
          // `<> 'rejete'` exclurait aussi les NULL (lignes actives).
          {
            OR: [
              { suppressionStatut: null },
              { suppressionStatut: SuppressionStatut.EN_ATTENTE },
            ],
          },
        ],
      },
      include: GRAPHE_SUPPRESSION[lien.modele].include,
    });
  }

  /** Charge une ligne du modèle avec les relations nécessaires à son libellé. */
  private charger(
    client: Client,
    modele: ModeleSuppression,
    ou: Record<string, unknown>,
  ): Promise<Ligne | null> {
    return delegue(client, modele).findFirst({
      where: ou,
      include: GRAPHE_SUPPRESSION[modele].include,
    });
  }

  /** Identifiant de la demande active qui contient la ligne, ou `null`. */
  private async demandeActiveDe(
    client: Client,
    modele: string,
    identifiant: string,
  ): Promise<number | null> {
    const element = await client.elementDemandeSuppression.findFirst({
      where: { modele, identifiant, active: true },
      select: { demandeId: true },
    });
    return element?.demandeId ?? null;
  }

  /** Passe une ligne d'un statut à l'autre ; échoue si elle a changé entre-temps. */
  private async changerStatut(
    client: Client,
    element: { modele: string; identifiant: string },
    avant: SuppressionStatut | null,
    apres: SuppressionStatut | null,
    erreur: () => Error,
  ): Promise<void> {
    const modele = element.modele as ModeleSuppression;
    const { count } = await delegue(client, modele).updateMany({
      where: {
        ...cleDe(modele, element.identifiant),
        suppressionStatut: avant,
      },
      data: { suppressionStatut: apres },
    });
    if (count !== 1) throw erreur();
  }

  /** Remet à NULL les références facultatives vers la ligne supprimée. */
  private async detacher(client: Client, modele: string, identifiant: string) {
    const definition = GRAPHE_SUPPRESSION[modele as ModeleSuppression];
    if (!definition.detachements?.length) return;
    const ligne = await this.charger(
      client,
      modele as ModeleSuppression,
      cleDe(modele as ModeleSuppression, identifiant),
    );
    if (!ligne) return;
    for (const detachement of definition.detachements) {
      await delegue(client, detachement.modele).updateMany({
        where: { [detachement.champ]: detachement.valeur(ligne) },
        data: { [detachement.champ]: null },
      });
    }
  }

  /**
   * Lignes dépendantes actives apparues depuis la demande : l'approbation les
   * laisserait orphelines.
   */
  private async nouvellesDependances(
    client: Client,
    demande: DemandeChargee,
  ): Promise<string[]> {
    const connues = new Set(
      demande.elements.map((e) => cleElement(e.modele, e.identifiant)),
    );
    const nouvelles: string[] = [];
    for (const element of demande.elements) {
      const modele = element.modele as ModeleSuppression;
      const definition = GRAPHE_SUPPRESSION[modele];
      const ligne = await this.charger(
        client,
        modele,
        cleDe(modele, element.identifiant),
      );
      if (!ligne) continue;
      await this.refuserSiUtilisee(client, modele, ligne);
      for (const lien of [
        ...(definition.regroupements ?? []),
        ...(definition.filles ?? []),
      ]) {
        const actives = await delegue(client, lien.modele).findMany({
          where: { AND: [lien.ou(ligne), { suppressionStatut: null }] },
          include: GRAPHE_SUPPRESSION[lien.modele].include,
        });
        for (const active of actives) {
          const fille = GRAPHE_SUPPRESSION[lien.modele];
          const id = String(active[fille.cle]);
          if (!connues.has(cleElement(lien.modele, id))) {
            nouvelles.push(`${fille.type} « ${fille.libelle(active)} »`);
          }
        }
      }
    }
    return nouvelles;
  }
}

type DemandeChargee = {
  id: number;
  statut: StatutDemandeSuppression;
  demandeeParId: number;
  racineLibelle: string;
  avecFilles: boolean;
  elements: {
    modele: string;
    identifiant: string;
    libelle: string;
  }[];
};
