import { ConflictException, HttpException, Injectable } from '@nestjs/common';
import { messageClient } from '../../../common/errors/message-client.js';
import { cleTexte } from '../../../common/utils/cle-texte.js';
import { periodeMois } from '../../../common/utils/periode-mois.js';
import type { UtilisateurAuthentifie } from '../../auth/auth.types.js';
import {
  parametresDe, ValeurRefusee, type Bornes, type Champ, type ChampAffiche, type Complement, type OptionChamp, type TypeChamp, type Valeurs,
} from '../domain/complement.js';
import type { Outil, OutilAction, OutilConsultation } from '../domain/outil.js';
import { enClair, ETATS, lireNumero, NOMS_ETATS, type EtatAffiche } from '../domain/etat-affiche.js';
import { ExecuteurOutilsService, refusParChamp } from './executeur-outils.service.js';

const MOIS = /^\d{4}-(0[1-9]|1[0-2])$/;
const JOUR = /^\d{4}-\d{2}-\d{2}$/;
const TEXTE_MAX = 100;
const SUGGESTIONS_MAX = 6;
const MANQUE: Record<TypeChamp, string> = {
  periode: 'Choisissez une période.',
  date: 'Choisissez une date.',
  texte: 'Écrivez une réponse.',
  choix: 'Choisissez une valeur.',
  personne: 'Choisissez une personne.',
  prestataire: 'Choisissez un prestataire.',
  attestation: 'Choisissez une attestation.',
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
    const { complement, erreurs, reste } = await this.lire(outil, valeurs, utilisateur);
    // Une question suffit : ce qu'une action accepte en plus est proposé en même temps, sauf si cela dépend de la fiche choisie.
    const avecFacultatifs = outil.genre === 'action' && !outil.actuels && Object.keys(erreurs).length > 0;
    const propose = (champ: ChampAffiche) =>
      reste.includes(champ.nom) || avecFacultatifs || parametresDe(champ).some((nom) => demander.includes(nom));
    complement.demandes = complement.champs
      .filter((champ) => champ.nom in erreurs || (!(champ.nom in complement.libelles) && propose(champ)))
      .map(({ nom }) => nom);
    // Un nom à chercher n'est pas une faute : l'écran affiche les résultats.
    const refus = Object.entries(erreurs).filter(([nom]) => !(nom in complement.recherches) && !this.manque(complement, nom, erreurs));
    if (refus.length > 0) complement.erreurs = Object.fromEntries(refus);
    return complement;
  }

  /**
   * Vérifie la réponse de l'utilisateur. `demandes` n'est pas vide quand la fiche est choisie mais que rien ne change encore.
   *
   * @throws ValeurRefusee avec un message par champ.
   */
  async verifier(outil: Outil, valeurs: Valeurs, utilisateur: UtilisateurAuthentifie): Promise<Complement> {
    const { complement, erreurs, reste } = await this.lire(outil, valeurs, utilisateur);
    if (Object.keys(erreurs).length > 0) throw new ValeurRefusee(erreurs);
    complement.demandes = reste;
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
      const { nom, facultatif, type } = champ;
      const options = (await champ.options?.(complement.valeurs)) ?? [];
      complement.champs.push(await afficher(champ, options));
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
    let reste: string[] = [];
    if (outil.genre === 'action' && outil.actuels && outil.champs.every(({ nom, facultatif }) => facultatif || !(nom in erreurs))) {
      complement.actuels = await outil.actuels(complement.valeurs);
      if (Object.keys(erreurs).length === 0) {
        const modifiables = Object.keys(complement.actuels);
        if (!modifiables.some((nom) => nom in complement.valeurs)) reste = modifiables;
      }
    }
    if (outil.genre === 'action' && Object.keys(erreurs).length === 0 && reste.length === 0) {
      Object.assign(erreurs, await this.essayer(outil, complement.valeurs, utilisateur));
      // La valeur refusée reste dans le champ, sans passer pour acceptée.
      for (const nom of Object.keys(erreurs)) delete complement.libelles[nom];
    }
    return { complement, erreurs, reste };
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
    { type, nom, depend, longueur = TEXTE_MAX, bornes, etats = ETATS }: Champ,
    options: readonly OptionChamp[],
    valeurs: Valeurs,
    utilisateur: UtilisateurAuthentifie,
  ): Promise<Lecture> {
    if (type === 'periode') return lirePeriode(valeurs);
    if (!(nom in valeurs)) return null;
    const valeur = String(valeurs[nom]).trim();
    switch (type) {
      case 'texte':
        return valeur.length > longueur
          ? { erreur: `${longueur} caractères au plus.`, saisie: valeur.slice(0, longueur) }
          : { valeurs: { [nom]: valeur }, libelle: valeur || '(vide)' };
      case 'date':
        return lireDate(nom, valeur, bornes?.() ?? {});
      case 'attestation':
        return this.lireAttestation(nom, valeur, etats, utilisateur);
      case 'choix': {
        // La liste dépend d'un champ encore inconnu : la page reprendra ce nom quand il sera choisi.
        if (depend && options.length === 0) return { erreur: MANQUE.choix, recherche: valeur.slice(0, TEXTE_MAX) };
        const option = choisir(options, valeur);
        return option
          ? { valeurs: { [nom]: option.valeur }, libelle: option.libelle }
          : { erreur: `« ${valeur.slice(0, 40)} » n’est pas dans la liste.` };
      }
      case 'personne':
        return this.identifier(nom, valeur, 'Personne introuvable : choisissez-en une autre.', async () => {
          const trouvees = await this.chercher<{ idp: string; nom: string; prenom: string; matricule: number }>('rechercher_personnes', { recherche: valeur }, utilisateur);
          const personne = trouvees.find(({ idp }) => idp === valeur) ?? seul(trouvees, valeur, (p) => `${p.nom} ${p.prenom}`);
          return personne && { valeur: personne.idp, libelle: `${personne.nom} ${personne.prenom}, matricule ${personne.matricule}` };
        });
      case 'prestataire':
        return this.identifier(nom, valeur, 'Prestataire introuvable : choisissez-en un autre.', async () => {
          const trouves = await this.chercher<{ id: number; nom: string; ville: string }>('rechercher_prestataires', {}, utilisateur);
          const prestataire = trouves.find(({ id }) => String(id) === valeur) ?? seul(trouves, valeur, (p) => p.nom);
          return prestataire && { valeur: prestataire.id, libelle: [prestataire.nom, prestataire.ville].filter(Boolean).join(', ') };
        });
    }
  }

  /** Par son numéro, ou par le nom complet de la personne si elle n'a qu'une attestation possible. */
  private lireAttestation(nom: string, saisie: string, etats: readonly EtatAffiche[], utilisateur: UtilisateurAuthentifie): Promise<Lecture> {
    const numero = lireNumero(saisie);
    return this.identifier(nom, saisie, 'Attestation introuvable : choisissez-en une autre.', async () => {
      const toutes = await this.chercher<AttestationTrouvee>('rechercher_attestations', {}, utilisateur);
      // Selon l'écran, l'année du numéro est celle de la demande ou de la prise en charge.
      const annees = ({ reference, datePEC }: AttestationTrouvee) => [reference.slice(0, 4), datePEC.slice(0, 4)];
      const trouvee = numero
        ? toutes.find((a) => a.id === numero.id && (!numero.annee || annees(a).includes(String(numero.annee))))
        : seul(toutes.filter(({ etat }) => etats.includes(etat)), saisie, (a) => a.beneficiaire);
      if (trouvee && !etats.includes(trouvee.etat)) {
        const possibles = etats.map((etat) => NOMS_ETATS[etat].toLowerCase()).join(' ou ');
        throw new ConflictException(`L’attestation ${trouvee.reference} est ${NOMS_ETATS[trouvee.etat].toLowerCase()}. Choisissez-en une ${possibles}.`);
      }
      return trouvee && { valeur: trouvee.id, libelle: `${trouvee.reference}, ${trouvee.beneficiaire}, ${trouvee.prestation}` };
    }, numero === null);
  }

  /** Un identifiant inconnu est traité comme un nom à chercher, sauf si c'est un numéro (`chercheUnNom` faux). */
  private async identifier(
    nom: string, saisie: string, absent: string, trouver: () => Promise<{ valeur: string | number; libelle: string } | undefined>, chercheUnNom = true,
  ): Promise<Lecture> {
    const recherche = chercheUnNom ? saisie.slice(0, TEXTE_MAX) : undefined;
    try {
      const trouve = await trouver();
      return trouve ? { valeurs: { [nom]: trouve.valeur }, libelle: trouve.libelle } : { erreur: absent, recherche };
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

interface AttestationTrouvee {
  id: number;
  reference: string;
  etat: EtatAffiche;
  beneficiaire: string;
  prestation: string;
  datePEC: string;
}

/** Mêmes mots dans n'importe quel ordre : « Marie Rabe » vaut « RABE Marie ». */
const cleNom = (nom: string) => cleTexte(nom).split(' ').sort().join(' ');

/** Le seul élément qui porte exactement ce nom. S'il y en a deux, l'utilisateur choisit. */
function seul<T>(elements: readonly T[], saisie: string, nommer: (element: T) => string): T | undefined {
  const cle = cleNom(saisie);
  const memes = cle ? elements.filter((element) => cleNom(nommer(element)) === cle) : [];
  return memes.length === 1 ? memes[0] : undefined;
}

async function afficher(
  { type, nom, libelle, question, facultatif, options: liste, depend, bornes, longueur, long, vidable, suggestions, etats }: Champ, options: readonly OptionChamp[],
): Promise<ChampAffiche> {
  return {
    type, nom, libelle, question, obligatoire: !facultatif,
    ...(liste && { options: options.map((option) => ({ valeur: option.valeur, libelle: option.libelle })) }),
    ...(depend && { depend }),
    ...bornes?.(),
    ...(type === 'texte' && { longueur: longueur ?? TEXTE_MAX }),
    ...(long && { long }),
    ...(vidable && { vidable }),
    ...(suggestions && { suggestions: (await suggestions()).slice(0, SUGGESTIONS_MAX) }),
    ...(etats && { etats }),
  };
}

/** AAAA-MM-JJ, ou JJ/MM/AAAA comme on l'écrit. */
function lireDate(nom: string, saisie: string, { min, max }: Bornes): Lecture {
  const iso = /^\d{2}\/\d{2}\/\d{4}$/.test(saisie) ? saisie.split('/').reverse().join('-') : saisie;
  const date = JOUR.test(iso) ? new Date(`${iso}T00:00:00Z`) : null;
  // « 2026-02-31 » deviendrait le 3 mars.
  if (!date || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== iso) return { erreur: 'Cette date n’existe pas : choisissez-en une autre.' };
  if ((min && iso < min) || (max && iso > max)) {
    const limites = min && max ? `entre le ${enClair(min)} et le ${enClair(max)}` : min ? `à partir du ${enClair(min)}` : `avant le ${enClair(max!)} inclus`;
    return { erreur: `Choisissez une date ${limites}.`, saisie: iso };
  }
  return { valeurs: { [nom]: iso }, libelle: enClair(iso) };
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
