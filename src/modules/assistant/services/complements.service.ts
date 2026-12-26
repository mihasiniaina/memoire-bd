import { ConflictException, HttpException, Injectable } from '@nestjs/common';
import { messageClient } from '../../../common/errors/message-client.js';
import { cleTexte } from '../../../common/utils/cle-texte.js';
import { periodeMois } from '../../../common/utils/periode-mois.js';
import type { UtilisateurAuthentifie } from '../../auth/auth.types.js';
import type { CodeFamille } from '../../beneficiary/types/idp.types.js';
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
  liste: 'Choisissez au moins une valeur.',
  personne: 'Choisissez une personne.',
  prestataire: 'Choisissez un prestataire.',
  attestation: 'Choisissez une attestation.',
};

/** Champ connu, absent (`null`), ou refusé avec la raison. `saisie` : valeur gardée pour la corriger. */
type Lecture =
  | { valeurs: Valeurs; libelle: string }
  /** `redemander` : la fiche vient d'être choisie, ce refus se montre sur la carte suivante. */
  | { erreur: string; recherche?: string; saisie?: string | string[]; redemander?: boolean }
  /** Comprise plus tard, quand la fiche sera choisie. */
  | { attente: Valeurs }
  | null;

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
    const { complement, erreurs, reste, sansObjet } = await this.lire(outil, valeurs, utilisateur, false);
    // Une question suffit : ce qu'une action accepte en plus est proposé en même temps, sauf si cela dépend de la fiche choisie.
    const avecFacultatifs = outil.genre === 'action' && !outil.actuels && Object.keys(erreurs).length > 0;
    const propose = (champ: ChampAffiche) =>
      reste.includes(champ.nom) || (avecFacultatifs && !sansObjet.includes(champ.nom)) || parametresDe(champ).some((nom) => demander.includes(nom));
    complement.demandes = complement.champs
      .filter((champ) => champ.nom in erreurs || (!(champ.nom in complement.libelles) && propose(champ)))
      .map(({ nom }) => nom);
    this.expliquer(complement, erreurs);
    return complement;
  }

  /**
   * Vérifie la réponse de l'utilisateur. `demandes` n'est pas vide quand la fiche est choisie mais que rien ne change encore.
   *
   * @throws ValeurRefusee avec un message par champ.
   */
  async verifier(outil: Outil, valeurs: Valeurs, utilisateur: UtilisateurAuthentifie): Promise<Complement> {
    const { complement, erreurs, reste, redemandes } = await this.lire(outil, valeurs, utilisateur, true);
    if (Object.keys(erreurs).some((nom) => !redemandes.includes(nom))) throw new ValeurRefusee(erreurs);
    complement.demandes = [...reste, ...redemandes];
    this.expliquer(complement, erreurs);
    return complement;
  }

  /** Valeurs refusées parmi celles déjà données, sans rien garder : l'écran le demande avant de passer au groupe suivant. */
  async controler(outil: Outil, valeurs: Valeurs, utilisateur: UtilisateurAuthentifie): Promise<Record<string, string>> {
    const { complement, erreurs } = await this.lire(outil, valeurs, utilisateur, true);
    return Object.fromEntries(Object.entries(erreurs).filter(([nom]) => !this.manque(complement, nom, erreurs)));
  }

  /** Un nom à chercher n'est pas une faute, l'écran affiche les résultats ; dans une liste, il faut dire lequel. */
  private expliquer(complement: Complement, erreurs: Record<string, string>): void {
    const enListe = (nom: string) => complement.champs.some((champ) => champ.nom === nom && champ.type === 'liste');
    const refus = Object.entries(erreurs).filter(([nom]) => (!(nom in complement.recherches) || enListe(nom)) && !this.manque(complement, nom, erreurs));
    if (refus.length > 0) complement.erreurs = Object.fromEntries(refus);
  }

  private manque({ champs }: Complement, nom: string, erreurs: Record<string, string>): boolean {
    const champ = champs.find((connu) => connu.nom === nom);
    return champ !== undefined && erreurs[nom] === MANQUE[champ.type];
  }

  /** `saisi` : valeurs choisies à l'écran, et non comprises par le modèle. */
  private async lire(outil: Outil, valeurs: Valeurs, utilisateur: UtilisateurAuthentifie, saisi: boolean) {
    const complement: Complement = {
      outil: outil.nom, titre: outil.titre, genre: outil.genre, champs: [], demandes: [], valeurs: {}, libelles: {}, recherches: {},
    };
    const erreurs: Record<string, string> = {};
    const redemandes: string[] = [];
    const sansObjet: string[] = [];
    const deduits: string[] = [];
    for (const champ of outil.champs) {
      const { nom, facultatif, type } = champ;
      const toutes = (await champ.options?.(complement.valeurs)) ?? [];
      complement.champs.push(await afficher(champ, toutes, complement.valeurs, utilisateur));
      const parent = champ.depend === undefined ? undefined : complement.valeurs[champ.depend];
      const options = parent === undefined ? toutes : toutes.filter(({ pour }) => pour === undefined || pour === parent);
      // Une agence n'a pas de service, un retraité n'a pas de fonction : ni demandé, ni gardé.
      if (parent !== undefined && ((champ.pour && !champ.pour.includes(String(parent))) || (toutes.length > 0 && options.length === 0))) {
        sansObjet.push(nom);
        continue;
      }
      const lu = type === 'liste'
        ? await lireListe(champ, options, valeurs, complement.valeurs, saisi, utilisateur)
        : await this.lireChamp(champ, options, valeurs, utilisateur);
      if (!lu) {
        const propose = saisi ? undefined : await champ.propose?.();
        if (propose !== undefined) Object.assign(complement, { valeurs: { ...complement.valeurs, [nom]: propose }, libelles: { ...complement.libelles, [nom]: propose } });
        else if (!facultatif) erreurs[nom] = MANQUE[type];
      } else if ('attente' in lu) {
        Object.assign(complement.valeurs, lu.attente);
      } else if ('erreur' in lu) {
        const ailleurs = type === 'choix' && parent !== undefined && nom in valeurs ? choisir(toutes, String(valeurs[nom])) : undefined;
        erreurs[nom] = ailleurs ? `« ${ailleurs.libelle} » ne va pas avec « ${complement.libelles[champ.depend!]} ».` : lu.erreur;
        if (lu.recherche) complement.recherches[nom] = lu.recherche;
        if (lu.saisie) complement.valeurs[nom] = lu.saisie;
        // Ce qui est retenu d'une liste reste lisible quand elle est refermée.
        if (Array.isArray(lu.saisie) && lu.saisie.length > 0) complement.libelles[nom] = lu.saisie.join(', ');
        if (lu.redemander) redemandes.push(nom);
      } else {
        Object.assign(complement.valeurs, lu.valeurs);
        complement.libelles[nom] = lu.libelle;
        // « Au service Paie » dit aussi la direction. À l'écran, l'utilisateur l'a déjà choisie.
        if (!saisi) deduits.push(...remonter(complement, erreurs, nom));
      }
    }
    if (outil.genre === 'action' && outil.controler) {
      for (const [nom, raison] of Object.entries(await outil.controler(complement.valeurs))) {
        erreurs[nom] ??= raison;
        delete complement.libelles[nom];
      }
    }
    let reste: string[] = [];
    if (outil.genre === 'action' && outil.actuels && outil.champs.every(({ nom, facultatif }) => facultatif || !(nom in erreurs))) {
      complement.actuels = await outil.actuels(complement.valeurs);
      for (const nom of deduits.filter((deduit) => complement.libelles[deduit] === complement.actuels![deduit])) {
        delete complement.valeurs[nom];
        delete complement.libelles[nom];
      }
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
    return { complement, erreurs, reste, redemandes, sansObjet };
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
    { type, nom, depend, longueur = TEXTE_MAX, bornes, etats = ETATS, parmi }: Champ,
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
      case 'liste':
        return null; // Lue par `lireListe`.
      case 'personne':
        return this.identifier(nom, valeur, 'Personne introuvable : choisissez-en une autre.', async () => {
          const toutes = await this.chercher<PersonneTrouvee>('rechercher_personnes', { recherche: valeur }, utilisateur);
          const trouvees = toutes.filter(({ type: lien }) => !parmi || lien === parmi);
          // Un conjoint porte le matricule de son agent : il désigne quelqu'un s'il est le seul.
          const memeMatricule = parmi ? trouvees.filter(({ matricule }) => String(matricule) === valeur.replace(/^0+/, '')) : [];
          const personne = trouvees.find(({ idp }) => idp === valeur) ?? (memeMatricule.length === 1 ? memeMatricule[0] : undefined) ?? seul(trouvees, valeur, (p) => `${p.nom} ${p.prenom}`);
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

interface PersonneTrouvee {
  idp: string;
  nom: string;
  prenom: string;
  matricule: number;
  type: CodeFamille;
}

interface AttestationTrouvee {
  id: number;
  reference: string;
  etat: EtatAffiche;
  beneficiaire: string;
  prestation: string;
  datePEC: string;
}

/** Remplit les champs dont dépend l'option choisie, s'ils n'ont pas été donnés. Renvoie leurs noms. */
function remonter({ champs, valeurs, libelles }: Complement, erreurs: Record<string, string>, nom: string): string[] {
  const { depend, options } = champs.find((champ) => champ.nom === nom)!;
  const pour = options?.find(({ valeur }) => valeur === valeurs[nom])?.pour;
  const parent = champs.find((champ) => champ.nom === depend);
  const option = parent?.options?.find(({ valeur }) => valeur === pour);
  if (!parent || !option || parent.nom in valeurs || (parent.nom in erreurs && erreurs[parent.nom] !== MANQUE[parent.type])) return [];
  valeurs[parent.nom] = option.valeur;
  libelles[parent.nom] = option.libelle;
  delete erreurs[parent.nom];
  return [parent.nom, ...remonter({ champs, valeurs, libelles } as Complement, erreurs, parent.nom)];
}

/** Mêmes mots dans n'importe quel ordre : « Marie Rabe » vaut « RABE Marie ». */
const cleNom = (nom: string) => cleTexte(nom).split(' ').sort().join(' ');

/** Le seul élément qui porte exactement ce nom. S'il y en a deux, l'utilisateur choisit. */
function seul<T>(elements: readonly T[], saisie: string, nommer: (element: T) => string): T | undefined {
  const cle = cleNom(saisie);
  const memes = cle ? elements.filter((element) => cleNom(nommer(element)) === cle) : [];
  return memes.length === 1 ? memes[0] : undefined;
}

/**
 * Liste entière choisie à l'écran, ou liste d'aujourd'hui avec ce que le modèle ajoute et retire. Un nom inconnu
 * n'est accepté que de l'utilisateur, à l'écran et avec le droit de l'ajouter : le modèle peut mal l'écrire.
 */
async function lireListe(
  { nom, ajout, ecarts }: Champ, options: readonly OptionChamp[], valeurs: Valeurs, connues: Valeurs, saisi: boolean, { permissions }: UtilisateurAuthentifie,
): Promise<Lecture> {
  const donnees = (parametre?: string) => (parametre && Array.isArray(valeurs[parametre]) ? valeurs[parametre] : []);
  const entiere = nom in valeurs && (saisi || !ecarts);
  const ajoutes = entiere ? donnees(nom) : [...donnees(ecarts?.ajoutes), ...donnees(nom)];
  const retires = entiere ? [] : donnees(ecarts?.retires);
  if (!entiere && ajoutes.length + retires.length === 0) return null;
  const depart = entiere ? [] : await ecarts?.depart(connues);
  if (ecarts && !depart) return { attente: { [ecarts.ajoutes]: ajoutes, [ecarts.retires]: retires } };

  const connus = new Map(options.map(({ valeur }) => [cleTexte(valeur), valeur]));
  const choisis = new Map((depart ?? []).map((valeur) => [cleTexte(valeur), valeur]));
  /** Le modèle peut tout écrire d'un bloc : « Radiologie, Échographie ». */
  const separer = (texte: string) => (saisi && entiere) || connus.has(cleTexte(texte)) ? [texte] : texte.split(/[,;\n]/).map((mot) => mot.trim()).filter(Boolean);
  const nouveau = saisi && entiere && ajout !== undefined && permissions.includes(ajout);
  const inconnus: string[] = [];
  for (const texte of ajoutes.flatMap(separer)) {
    const cle = cleTexte(texte);
    const connu = connus.get(cle) ?? (nouveau && cle ? texte.trim().replace(/\s+/g, ' ') : undefined);
    if (connu) choisis.set(cle, connu);
    else inconnus.push(texte);
  }
  const absents = retires.flatMap(separer).filter((texte) => !choisis.delete(cleTexte(texte)));
  const saisie = [...choisis.values()].sort((a, b) => a.localeCompare(b, 'fr'));
  const citer = (noms: string[]) => noms.map((texte) => `« ${texte.slice(0, 40)} »`).join(', ');
  const refus = [
    ...(inconnus.length ? [`${citer(inconnus)} : pas dans la liste.`] : []),
    ...(absents.length ? [`${citer(absents)} : pas parmi les valeurs actuelles.`] : []),
  ];
  if (refus.length > 0) return { erreur: refus.join(' '), recherche: inconnus[0]?.slice(0, TEXTE_MAX), saisie, redemander: !entiere };
  if (saisie.length === 0) return { erreur: MANQUE.liste, redemander: !entiere };
  return { valeurs: { [nom]: saisie }, libelle: saisie.join(', ') };
}

async function afficher(
  { type, nom, libelle, question, facultatif, options: liste, depend, pour, parmi, aide, bornes, longueur, long, vidable, suggestions, etats, groupe, ajout, ecarts }: Champ,
  options: readonly OptionChamp[], connues: Valeurs, { permissions }: UtilisateurAuthentifie,
): Promise<ChampAffiche> {
  const coches = await ecarts?.depart(connues);
  return {
    type, nom, libelle, question, obligatoire: !facultatif,
    ...(liste && { options: options.map((option) => ({ valeur: option.valeur, libelle: option.libelle, ...(option.pour && { pour: option.pour }) })) }),
    ...(depend && { depend }),
    ...(pour && { pour }),
    ...(parmi && { parmi }),
    ...(aide && { aide }),
    ...bornes?.(),
    ...(type === 'texte' && { longueur: longueur ?? TEXTE_MAX }),
    ...(long && { long }),
    ...(vidable && { vidable }),
    ...(suggestions && { suggestions: (await suggestions()).slice(0, SUGGESTIONS_MAX) }),
    ...(etats && { etats }),
    ...(groupe && { groupe }),
    ...(ajout && permissions.includes(ajout) && { ajout: true }),
    ...(coches && { coches }),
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
  const proches = cle ? options.filter((o) => [o.valeur, o.libelle, o.nom ?? '', ...(o.synonymes ?? [])].some((texte) => cleTexte(texte) === cle)) : [];
  if (proches.length > 0 || cle.length < 3) return proches.length === 1 ? proches[0] : undefined;
  // « Toamasina » pour « Agence Toamasina » : la fin du nom, en mots entiers, si elle n'en désigne qu'un.
  const finales = options.filter(({ nom }) => nom && cleTexte(nom).endsWith(` ${cle}`));
  return finales.length === 1 ? finales[0] : undefined;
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
