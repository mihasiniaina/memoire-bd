import { HttpException, Injectable } from '@nestjs/common';
import { messageClient } from '../../../common/errors/message-client.js';
import { cleTexte } from '../../../common/utils/cle-texte.js';
import { periodeMois } from '../../../common/utils/periode-mois.js';
import type { UtilisateurAuthentifie } from '../../auth/auth.types.js';
import {
  parametresDe, ValeurRefusee, type Champ, type ChampAffiche, type Complement, type OptionChamp, type TypeChamp, type Valeurs,
} from '../domain/complement.js';
import type { Outil, OutilAction, OutilConsultation } from '../domain/outil.js';
import { ExecuteurOutilsService, refusParChamp } from './executeur-outils.service.js';

const MOIS = /^\d{4}-(0[1-9]|1[0-2])$/;
const TEXTE_MAX = 100;
const MANQUE: Record<TypeChamp, string> = {
  periode: 'Choisissez une période.',
  texte: 'Écrivez une réponse.',
  choix: 'Choisissez une valeur.',
  personne: 'Choisissez une personne.',
  prestataire: 'Choisissez un prestataire.',
};

/** Champ connu, absent (`null`), ou refusé avec la raison. `saisie` : valeur gardée pour la corriger. */
type Lecture = { valeurs: Valeurs; libelle: string } | { erreur: string; recherche?: string; saisie?: string } | null;

const nommerMois = (mois: string, avecAnnee = true) =>
  new Date(`${mois}-01T00:00:00Z`).toLocaleDateString('fr-FR', {
    month: 'long', timeZone: 'UTC', ...(avecAnnee && { year: 'numeric' }),
  });

/** Complète les paramètres d'une lecture ou d'une action avec l'utilisateur, au lieu de laisser le modèle deviner. */
@Injectable()
export class ComplementsService {
  constructor(private readonly executeur: ExecuteurOutilsService) {}

  /** Ce qui est compris, et dans `demandes` ce qu'il faut demander. Une valeur fausse est redemandée. */
  async demander(
    outil: Outil,
    valeurs: Valeurs,
    demander: readonly string[],
    utilisateur: UtilisateurAuthentifie,
  ): Promise<Complement> {
    const { complement, erreurs } = await this.lire(outil, valeurs, utilisateur);
    complement.demandes = complement.champs
      .filter((champ) => champ.nom in erreurs || (!(champ.nom in complement.libelles) && parametresDe(champ).some((nom) => demander.includes(nom))))
      .map(({ nom }) => nom);
    // Un nom à chercher n'est pas une faute : l'écran affiche les résultats.
    const refus = Object.entries(erreurs).filter(([nom]) => !(nom in complement.recherches) && !this.manque(complement, nom, erreurs));
    if (refus.length > 0) complement.erreurs = Object.fromEntries(refus);
    return complement;
  }

  /**
   * Vérifie la réponse de l'utilisateur.
   *
   * @throws ValeurRefusee avec un message par champ.
   */
  async verifier(outil: Outil, valeurs: Valeurs, utilisateur: UtilisateurAuthentifie): Promise<Complement> {
    const { complement, erreurs } = await this.lire(outil, valeurs, utilisateur);
    if (Object.keys(erreurs).length > 0) throw new ValeurRefusee(erreurs);
    return complement;
  }

  private manque({ champs }: Complement, nom: string, erreurs: Record<string, string>): boolean {
    const champ = champs.find((connu) => connu.nom === nom);
    return champ !== undefined && erreurs[nom] === MANQUE[champ.type];
  }

  private async lire(outil: Outil, valeurs: Valeurs, utilisateur: UtilisateurAuthentifie) {
    const complement: Complement = {
      outil: outil.nom, titre: outil.titre, genre: outil.genre, champs: [], demandes: [], valeurs: {}, libelles: {}, recherches: {},
    };
    const erreurs: Record<string, string> = {};
    for (const champ of outil.champs) {
      const { type, nom, libelle, question, facultatif } = champ;
      const affiche: ChampAffiche = { type, nom, libelle, question, obligatoire: !facultatif };
      const options = (await champ.options?.()) ?? [];
      if (champ.options) affiche.options = options.map((option) => ({ valeur: option.valeur, libelle: option.libelle }));
      complement.champs.push(affiche);
      const lu = await this.lireChamp(champ, options, valeurs, utilisateur);
      if (!lu) {
        if (!facultatif) erreurs[nom] = MANQUE[type];
      } else if ('erreur' in lu) {
        erreurs[nom] = lu.erreur;
        if (lu.recherche) complement.recherches[nom] = lu.recherche;
        if (lu.saisie) complement.valeurs[nom] = lu.saisie;
      } else {
        Object.assign(complement.valeurs, lu.valeurs);
        complement.libelles[nom] = lu.libelle;
      }
    }
    if (outil.genre === 'action' && Object.keys(erreurs).length === 0) {
      Object.assign(erreurs, await this.essayer(outil, complement.valeurs, utilisateur));
      // La valeur refusée reste dans le champ, sans passer pour acceptée.
      for (const nom of Object.keys(erreurs)) delete complement.libelles[nom];
    }
    return { complement, erreurs };
  }

  /** Règles de l'API puis préparation, sans rien enregistrer : un refus se voit avant la carte. */
  private async essayer(
    outil: OutilAction<never>, valeurs: Valeurs, utilisateur: UtilisateurAuthentifie,
  ): Promise<Record<string, string>> {
    const refus = await refusParChamp(outil, valeurs);
    if (Object.keys(refus).length > 0) return refus;
    try {
      await outil.preparer(await this.executeur.valider(outil, valeurs, utilisateur), { utilisateur });
      return {};
    } catch (erreur) {
      if (erreur instanceof ValeurRefusee) return erreur.champs;
      throw erreur;
    }
  }

  private async lireChamp(
    { type, nom }: Champ,
    options: readonly OptionChamp[],
    valeurs: Valeurs,
    utilisateur: UtilisateurAuthentifie,
  ): Promise<Lecture> {
    if (type === 'periode') return lirePeriode(valeurs);
    if (!(nom in valeurs)) return null;
    const valeur = String(valeurs[nom]).trim();
    switch (type) {
      case 'texte':
        return valeur.length > TEXTE_MAX
          ? { erreur: `${TEXTE_MAX} caractères au plus.`, saisie: valeur.slice(0, TEXTE_MAX) }
          : { valeurs: { [nom]: valeur }, libelle: valeur };
      case 'choix': {
        const option = choisir(options, valeur);
        return option
          ? { valeurs: { [nom]: option.valeur }, libelle: option.libelle }
          : { erreur: `« ${valeur.slice(0, 40)} » n’est pas dans la liste.` };
      }
      case 'personne':
        return this.identifier(nom, valeur, valeur, 'Personne introuvable : choisissez-en une autre.', async () => {
          const trouvees = await this.chercher<{ idp: string; nom: string; prenom: string; matricule: number }>('rechercher_personnes', { recherche: valeur }, utilisateur);
          const personne = trouvees.find(({ idp }) => idp === valeur);
          return personne && `${personne.nom} ${personne.prenom}, matricule ${personne.matricule}`;
        });
      case 'prestataire':
        return this.identifier(nom, valeur, Number(valeur), 'Prestataire introuvable : choisissez-en un autre.', async () => {
          const trouves = await this.chercher<{ id: number; nom: string; ville: string }>('rechercher_prestataires', {}, utilisateur);
          const prestataire = trouves.find(({ id }) => String(id) === valeur);
          return prestataire && [prestataire.nom, prestataire.ville].filter(Boolean).join(', ');
        });
    }
  }

  /** Un identifiant inconnu est traité comme un nom à chercher. */
  private async identifier(
    nom: string, saisie: string, valeur: string | number, absent: string, trouver: () => Promise<string | undefined>,
  ): Promise<Lecture> {
    const recherche = saisie.slice(0, TEXTE_MAX);
    try {
      const libelle = await trouver();
      return libelle ? { valeurs: { [nom]: valeur }, libelle } : { erreur: absent, recherche };
    } catch (erreur) {
      // Droit manquant : l'écran le dit. Une panne, elle, doit remonter.
      if (!(erreur instanceof HttpException)) throw erreur;
      return { erreur: messageClient(erreur), recherche };
    }
  }

  private async chercher<T>(nom: string, bruts: object, utilisateur: UtilisateurAuthentifie): Promise<T[]> {
    const outil = this.executeur.trouver(nom, utilisateur) as OutilConsultation<never>;
    const arguments_ = await this.executeur.valider(outil, bruts, utilisateur);
    return ((await outil.executer(arguments_, { utilisateur, complet: true })) as { elements: T[] }).elements;
  }
}

/** Valeur exacte, ou même nom à l'écriture près. Deux options de même nom : l'utilisateur choisit. */
function choisir(options: readonly OptionChamp[], saisie: string): OptionChamp | undefined {
  const exacte = options.find(({ valeur }) => valeur === saisie);
  if (exacte) return exacte;
  const cle = cleTexte(saisie);
  const proches = cle ? options.filter((o) => [o.valeur, o.libelle, o.nom ?? ''].some((texte) => cleTexte(texte) === cle)) : [];
  return proches.length === 1 ? proches[0] : undefined;
}

function lirePeriode(valeurs: Valeurs): Lecture {
  // Un seul mois donné vaut pour les deux.
  const du = String(valeurs.du ?? valeurs.au ?? '');
  const au = String(valeurs.au ?? valeurs.du ?? '');
  if (!du) return null;
  if (!MOIS.test(du) || !MOIS.test(au)) return { erreur: 'Choisissez un mois de début et un mois de fin.' };
  try {
    periodeMois(du, au);
  } catch (erreur) {
    return { erreur: messageClient(erreur) };
  }
  const memeAnnee = du.slice(0, 4) === au.slice(0, 4);
  const libelle = du === au ? nommerMois(du) : `${nommerMois(du, !memeAnnee)} à ${nommerMois(au)}`;
  return { valeurs: { du, au }, libelle };
}
