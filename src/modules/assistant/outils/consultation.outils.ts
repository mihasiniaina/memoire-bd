import { Injectable, NotFoundException } from '@nestjs/common';
import { dateAujourdhuiAntananarivo } from '../../../common/date.util.js';
import { cleTexte } from '../../../common/utils/cle-texte.js';
import { periodeMois } from '../../../common/utils/periode-mois.js';
import { AttestationRepository } from '../../attestation/repositories/attestation.repository.js';
import { BeneficiaryRepository } from '../../beneficiary/repositories/beneficiary.repository.js';
import type { ActionLisibleDto } from '../../journal/dtos/journal.dto.js';
import { JournalService } from '../../journal/journal.service.js';
import { LocationRepository } from '../../location/repositories/location.repository.js';
import { NotificationLectureService } from '../../notification/notification-lecture.service.js';
import { ReadProviderUseCase } from '../../provider/use-cases/provider.read.js';
import { PERMISSIONS } from '../../securite/permissions/permission-codes.js';
import { StatistiquesRepository } from '../../statistiques/repositories/statistiques.repository.js';
import { StatistiquesService } from '../../statistiques/statistiques.service.js';
import { PeriodeMoisQueryDto } from '../../../common/dtos/periode-mois.dto.js';
import type { Champ, OptionChamp } from '../domain/complement.js';
import { ETATS_CONVENTION, etatConvention, NOMS_CONVENTION } from '../domain/convention.js';
import { ETATS, etatAffiche, jour, NOMS_ETATS, referenceDe } from '../domain/etat-affiche.js';
import { choix, consultation, entier, facultatif, schema, texte, type Outil } from '../domain/outil.js';
import {
  LECTURES_NOTIFICATIONS,
  JournalArgs,
  NotificationsArgs,
  RechercheAttestationsArgs,
  RecherchePrestatairesArgs,
  RechercheTexteArgs,
  StatistiquesBeneficiaireArgs,
} from '../dtos/arguments-outils.dto.js';

const LIGNES_MAXIMUM = 30;
/** Jour d'un instant à Antananarivo (UTC+3 toute l'année), comme dans l'application. */
export const jourLocal = (instant: Date) => jour(new Date(instant.getTime() + 3 * 3600_000));

/** Le total est toujours exact, même quand la liste est coupée. */
const limiter = <T>(elements: T[], complet = false) => ({
  total: elements.length,
  listeComplete: complet || elements.length <= LIGNES_MAXIMUM,
  elements: complet ? elements : elements.slice(0, LIGNES_MAXIMUM),
});

/** Sans accents ni majuscules. Une recherche sans lettre ni chiffre (« ??? ») ne trouve rien. */
const contient = (valeur: string, cherche: string): boolean => {
  const cle = cleTexte(cherche);
  return cle !== '' && cleTexte(valeur).includes(cle);
};

const ACTIONS_PAR_PAGE = 10;
const NOTIFICATIONS_MAXIMUM = 20;
const court = (valeur: string) => (valeur.length > 80 ? `${valeur.slice(0, 80)}…` : valeur);

/** Une action peut toucher plus de 1 000 lignes : on en donne le nombre et les premières. */
const condenser = ({ date, utilisateur, action, details }: ActionLisibleDto) => ({
  date,
  utilisateur,
  action,
  elementsTouches: details.length,
  premiers: details.slice(0, 3).map(({ operation, element, designation, modifications }) => ({
    element: `${operation} : ${element} ${court(designation)}`,
    modifications: modifications
      .slice(0, 5)
      .map(({ champ, avant, apres }) => `${champ} : ${court(String(avant ?? '—'))} → ${court(String(apres ?? '—'))}`),
  })),
});

export const PERIODE = {
  du: texte('Premier mois inclus, AAAA-MM.'),
  au: texte('Dernier mois inclus, AAAA-MM. 12 mois au plus.'),
};

export const CHAMP_PERIODE: Champ = { type: 'periode', nom: 'periode', libelle: 'Période', question: 'Sur quelle période ?' };
const CHAMP_PERSONNE: Champ = { type: 'personne', nom: 'idpBeneficiaire', libelle: 'Personne', question: 'Quelle personne ?' };
/** Noms sans doublon, dans l'ordre alphabétique. */
const enOptions = (noms: string[]): OptionChamp[] =>
  [...new Set(noms.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr')).map((nom) => ({ valeur: nom, libelle: nom }));

/** Outils de lecture. Chaque résultat ne contient que les champs utiles à la réponse. */
@Injectable()
export class OutilsConsultation {
  constructor(
    private readonly beneficiaires: BeneficiaryRepository,
    private readonly prestataires: ReadProviderUseCase,
    private readonly lieux: LocationRepository,
    private readonly attestations: AttestationRepository,
    private readonly statistiques: StatistiquesService,
    private readonly statistiquesNominatives: StatistiquesRepository,
    private readonly journal: JournalService,
    private readonly notifications: NotificationLectureService,
  ) {}

  readonly outils: readonly Outil[] = [
    consultation<RechercheTexteArgs>({
      nom: 'rechercher_personnes',
      titre: 'Chercher une personne',
      description:
        'Trouve des agents, conjoints et enfants par nom, prénom, matricule ou IDP. À appeler avant tout outil qui demande un IDP ou un matricule. Un conjoint ou un enfant porte le matricule de son agent.',
      parametres: schema({ recherche: texte('Mots du nom, matricule ou IDP.') }),
      champs: [{ type: 'texte', nom: 'recherche', libelle: 'Nom ou matricule', question: 'Qui cherchez-vous ?' }],
      dto: RechercheTexteArgs,
      permissions: [PERMISSIONS.beneficiaires.lire],
      executer: async ({ recherche }, { complet }) => {
        const mots = cleTexte(recherche).split(' ');
        const trouves = (await this.beneficiaires.findAll()).filter((b) =>
          mots.every((mot) => contient(`${b.nom} ${b.prenom} ${b.matricule} ${b.idp}`, mot)),
        );
        return limiter(
          trouves.map(({ nom, prenom, idp, matricule, codeFamille }) => ({
            nom, prenom, idp, matricule, type: codeFamille,
          })),
          complet,
        );
      },
    }),

    consultation<RecherchePrestatairesArgs>({
      nom: 'rechercher_prestataires',
      titre: 'Chercher un prestataire',
      description:
        'Trouve des prestataires (cliniques, pharmacies…) par nom, ville, prestation couverte ou état de la convention, avec leurs identifiants et leur fin de convention.',
      parametres: schema({
        nom: facultatif(texte('Partie du nom.')),
        ville: facultatif(texte('Ville.')),
        prestation: facultatif(texte('Prestation couverte, par exemple « radiologie ».')),
        convention: facultatif(choix(ETATS_CONVENTION, 'État de la convention. A_RENOUVELER : finit dans les 60 jours.')),
      }),
      champs: [
        { type: 'texte', nom: 'nom', libelle: 'Nom', question: 'Quel nom ?', facultatif: true },
        { type: 'choix', nom: 'ville', libelle: 'Ville', question: 'Dans quelle ville ?', facultatif: true, options: () => this.villes() },
        { type: 'choix', nom: 'prestation', libelle: 'Prestation', question: 'Pour quelle prestation ?', facultatif: true, options: () => this.prestations() },
        {
          type: 'choix', nom: 'convention', libelle: 'Convention', question: 'Quel état de convention ?', facultatif: true,
          options: async () => ETATS_CONVENTION.map((valeur) => ({ valeur, libelle: NOMS_CONVENTION[valeur] })),
        },
      ],
      dto: RecherchePrestatairesArgs,
      permissions: [PERMISSIONS.prestataires.lire, PERMISSIONS.lieux.lire],
      executer: async ({ nom, ville, prestation, convention }, { complet }) => {
        const aujourdhui = dateAujourdhuiAntananarivo();
        const [prestataires, lieux] = await Promise.all([this.prestataires.findAll(), this.lieux.findAll()]);
        const villes = new Map(lieux.map((lieu) => [lieu.id, lieu.nom]));
        return limiter(
          prestataires
            .map((p) => ({
              id: p.id,
              nom: p.nom,
              ville: villes.get(p.lieuID) ?? '',
              finConvention: jour(p.dateFinConvention),
              convention: etatConvention(p.dateFinConvention, aujourdhui),
              prestations: p.prestations,
            }))
            .filter(
              (p) =>
                (!nom || contient(p.nom, nom)) &&
                (!ville || contient(p.ville, ville)) &&
                (!convention || p.convention === convention) &&
                (!prestation || p.prestations.some((couverte) => contient(couverte.nom, prestation))),
            ),
          complet,
        );
      },
    }),

    consultation<RechercheAttestationsArgs>({
      nom: 'rechercher_attestations',
      titre: 'Suivre les attestations',
      description:
        'Liste les attestations (PEC), les plus récentes d’abord, et compte celles qui correspondent. À utiliser pour savoir où en est l’attestation d’une personne, ou combien sont dans un état. Pour des totaux par prestataire ou par prestation, préférer statistiques_attestations.',
      parametres: schema({
        etat: facultatif(choix(ETATS, 'VALIDEE : validée, pas encore utilisée ni expirée.')),
        idpBeneficiaire: facultatif(texte('IDP donné par rechercher_personnes.')),
        prestataireID: facultatif(entier('Identifiant donné par rechercher_prestataires.')),
        du: facultatif(texte('Premier mois de demande, AAAA-MM ; avec « au ».')),
        au: facultatif(texte('Dernier mois de demande, AAAA-MM ; avec « du ».')),
      }),
      champs: [
        { type: 'choix', nom: 'etat', libelle: 'État', question: 'Dans quel état ?', facultatif: true, options: async () => ETATS.map((valeur) => ({ valeur, libelle: NOMS_ETATS[valeur] })) },
        { ...CHAMP_PERSONNE, facultatif: true },
        { type: 'prestataire', nom: 'prestataireID', libelle: 'Prestataire', question: 'Quel prestataire ?', facultatif: true },
        { ...CHAMP_PERIODE, facultatif: true },
      ],
      dto: RechercheAttestationsArgs,
      permissions: [PERMISSIONS.attestations.lire],
      executer: async ({ etat, idpBeneficiaire, prestataireID, du, au }, { complet }) => {
        const periode = du || au ? periodeMois(du ?? au!, au ?? du!) : null;
        const aujourdhui = dateAujourdhuiAntananarivo();
        const trouvees = (await this.attestations.findAll()).filter(
          (a) =>
            (!etat || etatAffiche(a, aujourdhui) === etat) &&
            (!idpBeneficiaire || a.idpBeneficiaire === idpBeneficiaire) &&
            (!prestataireID || a.prestataireID === prestataireID) &&
            (!periode || (a.createdAt >= periode.debut && a.createdAt < periode.fin)),
        );
        return limiter(
          trouvees.map((a) => ({
            id: a.id,
            reference: referenceDe(a),
            etat: etatAffiche(a, aujourdhui),
            beneficiaire: `${a.beneficiary.nom} ${a.beneficiary.prenom}`,
            prestataire: a.libelles?.prestataire ?? null,
            prestation: a.naturePrestation,
            demandeeLe: jourLocal(a.createdAt),
            datePEC: jour(a.datePEC),
            expireLe: jour(a.dateExpiration),
            motifRefus: a.motifRefus,
          })),
          complet,
        );
      },
    }),

    consultation<PeriodeMoisQueryDto>({
      nom: 'statistiques_attestations',
      titre: 'Récapituler les attestations en chiffres',
      description:
        'Totaux officiels des attestations d’une période, sans nom de bénéficiaire : par mois, prestation, ville et prestataire, avec l’avis sur chaque prestataire. À utiliser pour tout récapitulatif chiffré.',
      parametres: schema(PERIODE),
      champs: [CHAMP_PERIODE],
      dto: PeriodeMoisQueryDto,
      permissions: [PERMISSIONS.statistiques.lire],
      executer: ({ du, au }) => this.statistiques.attestations(periodeMois(du, au)),
    }),

    consultation<StatistiquesBeneficiaireArgs>({
      nom: 'statistiques_beneficiaire',
      titre: 'Voir les prestations d’une personne',
      description:
        'Prestations demandées par un bénéficiaire sur une période, et chez quels prestataires (données de santé). Ne donne pas l’état d’une attestation.',
      parametres: schema({ idpBeneficiaire: texte('IDP donné par rechercher_personnes.'), ...PERIODE }),
      champs: [CHAMP_PERSONNE, CHAMP_PERIODE],
      dto: StatistiquesBeneficiaireArgs,
      permissions: [PERMISSIONS.statistiques.beneficiaires],
      executer: async ({ idpBeneficiaire, du, au }) => {
        const detail = await this.statistiquesNominatives.beneficiaire(idpBeneficiaire, periodeMois(du, au));
        if (!detail) throw new NotFoundException('Bénéficiaire introuvable.');
        return detail;
      },
    }),

    consultation<PeriodeMoisQueryDto>({
      nom: 'resumer_journal',
      titre: 'Résumer le journal des actions',
      description:
        'Nombre d’actions du journal sur une période, par utilisateur, par type d’action et par jour. À utiliser pour récapituler l’activité.',
      parametres: schema(PERIODE),
      champs: [CHAMP_PERIODE],
      dto: PeriodeMoisQueryDto,
      permissions: [PERMISSIONS.journal.lire],
      executer: ({ du, au }) => this.journal.resumer(du, au),
    }),

    consultation<JournalArgs>({
      nom: 'lire_journal',
      titre: 'Lire le détail du journal',
      description:
        'Détail des actions du journal, 10 par page, les plus récentes d’abord : date, auteur, premiers éléments touchés, valeurs avant et après.',
      parametres: schema({ ...PERIODE, page: entier('Page, à partir de 1.') }),
      champs: [CHAMP_PERIODE],
      defauts: { page: 1 },
      dto: JournalArgs,
      permissions: [PERMISSIONS.journal.lire],
      executer: async ({ du, au, page }) => {
        const { total, actions } = await this.journal.lister(du, au, page, ACTIONS_PAR_PAGE);
        return { total, page, pages: Math.ceil(total / ACTIONS_PAR_PAGE), actions: actions.map(condenser) };
      },
    }),

    consultation<NotificationsArgs>({
      nom: 'lire_notifications',
      titre: 'Lire les notifications',
      description: 'Notifications de l’utilisateur, les plus récentes d’abord, et nombre de non lues. Ne les marque pas comme lues.',
      parametres: schema({ statut: facultatif(choix(LECTURES_NOTIFICATIONS, 'Lues ou non lues.')) }),
      champs: [{
        type: 'choix', nom: 'statut', libelle: 'Notifications', question: 'Lesquelles ?', facultatif: true,
        options: async () => [{ valeur: 'NON_LUE', libelle: 'Non lues' }, { valeur: 'LUE', libelle: 'Lues' }],
      }],
      dto: NotificationsArgs,
      permissions: [PERMISSIONS.assistant.utiliser],
      executer: async ({ statut }, { utilisateur }) => {
        const [page, nonLues] = await Promise.all([
          this.notifications.lister(utilisateur.id, { statut, taille: NOTIFICATIONS_MAXIMUM }),
          this.notifications.compterNonLues(utilisateur.id),
        ]);
        return {
          nonLues,
          listeComplete: page.curseurSuivant === null,
          notifications: page.notifications.map(({ titre, message, acteurNom, creeeLe, statut: lecture }) => ({
            titre, message, auteur: acteurNom, date: jourLocal(new Date(creeeLe)), lue: lecture === 'LUE',
          })),
        };
      },
    }),
  ];

  /** Villes où il y a un prestataire. */
  private async villes(): Promise<OptionChamp[]> {
    const [prestataires, lieux] = await Promise.all([this.prestataires.findAll(), this.lieux.findAll()]);
    const utiles = new Set(prestataires.map(({ lieuID }) => lieuID));
    return enOptions(lieux.filter(({ id }) => utiles.has(id)).map(({ nom }) => nom));
  }

  /** Prestations couvertes par au moins un prestataire. */
  private async prestations(): Promise<OptionChamp[]> {
    return enOptions((await this.prestataires.findAll()).flatMap(({ prestations }) => prestations.map(({ nom }) => nom)));
  }
}
