import { HttpException, Injectable } from '@nestjs/common';
import { dateAujourdhuiAntananarivo } from '../../../common/date.util.js';
import { messageClient } from '../../../common/errors/message-client.js';
import { env } from '../../../common/settings/env.validator.js';
import { cleTexte } from '../../../common/utils/cle-texte.js';
import { periodeMois } from '../../../common/utils/periode-mois.js';
import { PeriodeMoisQueryDto } from '../../../common/dtos/periode-mois.dto.js';
import { etatAttestation } from '../../attestation/domain/etat-attestation.js';
import { changerPrestation, choisirPrestation } from '../../attestation/domain/prestation-attestation.js';
import { calculerExpiration } from '../../attestation/domain/validite.js';
import { EXPLICATION_LONGUEUR_MAX, MOTIF_LONGUEUR_MAX } from '../../attestation/dtos/reject-attestation.dto.js';
import { AttestationRepository } from '../../attestation/repositories/attestation.repository.js';
import type { ReadAttestation } from '../../attestation/types/attestation.types.js';
import { ReadAttestationUseCase } from '../../attestation/use-cases/attestation.read.js';
import { ReviewAttestationUseCase } from '../../attestation/use-cases/attestation.review.js';
import { SaveAttestationUseCase } from '../../attestation/use-cases/attestation.save.js';
import { UpdateAttestationUseCase } from '../../attestation/use-cases/attestation.update.js';
import { UseAttestationUseCase, verifierUtilisation } from '../../attestation/use-cases/attestation.use.js';
import { BeneficiaryRepository } from '../../beneficiary/repositories/beneficiary.repository.js';
import type { ReadBeneficiary } from '../../beneficiary/types/beneficiary.types.js';
import { UpdateBeneficiaryUseCase } from '../../beneficiary/use-cases/beneficiary.update.js';
import { LocationRepository } from '../../location/repositories/location.repository.js';
import { ProviderRepository } from '../../provider/repositories/provider.repository.js';
import type { ReadProvider } from '../../provider/types/provider.types.js';
import { PERMISSIONS } from '../../securite/permissions/permission-codes.js';
import { ValeurRefusee, type Bornes, type Champ, type Valeurs } from '../domain/complement.js';
import { enClair, etatAffiche, jour, referenceDe, type EtatAffiche } from '../domain/etat-affiche.js';
import { action, consultation, entier, schema, type LigneProposition, type Outil, type Proposition } from '../domain/outil.js';
import {
  AttestationArgs, DemanderAttestationArgs, ModifierAttestationArgs, OBSERVATION_MAX, ObservationArgs, RefuserAttestationArgs, SERVICE_MAX,
  UtiliserAttestationArgs,
} from '../dtos/arguments-outils.dto.js';
import { CHAMP_PERIODE, jourLocal, PERIODE } from './consultation.outils.js';

const { attestations: DROITS, beneficiaires, prestataires, lieux, journal } = PERMISSIONS;
const LIENS: Record<ReadBeneficiary['codeFamille'], string> = { AGENT: 'agent', CONJOINT: 'conjoint', ENFANT: 'enfant' };
const nomComplet = ({ nom, prenom }: { nom: string; prenom: string }) => `${nom} ${prenom}`;
const decrire = (p: ReadBeneficiary) => `${nomComplet(p)}, ${LIENS[p.codeFamille]}, matricule ${p.matricule}`;

const champAttestation = (question: string, etats?: readonly EtatAffiche[]): Champ => ({
  type: 'attestation', nom: 'attestation', libelle: 'Attestation', question, etats,
});

/** Mêmes jours que `DansFenetreJours`, qui reste la règle appliquée. */
const fenetre = (): Bornes => {
  const decaler = (jours: number) => {
    const date = new Date();
    date.setDate(date.getDate() + jours);
    return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
  };
  return { min: decaler(-env.PEC_JOURS_PASSE_MAX), max: decaler(env.PEC_JOURS_FUTUR_MAX) };
};

/** Applique une règle de l'API ; son refus s'affiche sous le champ qui permet de le corriger. */
async function surChamp<T>(champ: string, regle: () => T | Promise<T>): Promise<T> {
  try {
    return await regle();
  } catch (erreur) {
    if (erreur instanceof HttpException) throw new ValeurRefusee({ [champ]: messageClient(erreur) });
    throw erreur;
  }
}

/** Attestations et observations : les règles sont celles de l'API, appelées en lecture avant d'afficher la carte. */
@Injectable()
export class OutilsAttestations {
  constructor(
    private readonly attestations: AttestationRepository,
    private readonly lecture: ReadAttestationUseCase,
    private readonly creation: SaveAttestationUseCase,
    private readonly modification: UpdateAttestationUseCase,
    private readonly decision: ReviewAttestationUseCase,
    private readonly utilisation: UseAttestationUseCase,
    private readonly beneficiaires: BeneficiaryRepository,
    private readonly modificationBeneficiaire: UpdateBeneficiaryUseCase,
    private readonly prestataires: ProviderRepository,
    private readonly lieux: LocationRepository,
  ) {}

  /** Champs communs à la demande et à la modification ; seule la demande les exige. */
  private champsDemande(facultatif: boolean, prestations: (connues: Valeurs) => Promise<number | undefined>): Champ[] {
    return [
      { type: 'personne', nom: 'idpBeneficiaire', libelle: 'Personne', question: 'Pour quelle personne ?', facultatif },
      { type: 'prestataire', nom: 'prestataireID', libelle: 'Prestataire', question: 'Chez quel prestataire ?', facultatif },
      {
        type: 'choix', nom: 'prestationID', libelle: 'Prestation', question: 'Quelle prestation ?', facultatif, depend: 'prestataireID',
        options: async (connues) => {
          const id = await prestations(connues);
          return id === undefined ? [] : (await this.prestataires.findById(id)).prestations.map((p) => ({ valeur: String(p.id), libelle: p.nom }));
        },
      },
      { type: 'date', nom: 'datePEC', libelle: 'Date', question: 'Quelle date de prise en charge ?', facultatif, bornes: fenetre },
      { type: 'texte', nom: 'servicePrestataire', libelle: 'Service', question: 'Quel service ?', facultatif: true, longueur: SERVICE_MAX },
    ];
  }

  readonly outils: readonly Outil[] = [
    consultation<AttestationArgs>({
      nom: 'lire_attestation',
      titre: 'Lire le dossier d’une attestation',
      description: 'Dossier complet d’une attestation, pour répondre à une question : dates, état, motif et explication du refus.',
      parametres: schema({ attestation: entier('Numéro sans l’année : 412 pour « 2026 - 412 ».') }),
      champs: [champAttestation('Quelle attestation ?')],
      dto: AttestationArgs,
      permissions: [DROITS.lire],
      executer: async ({ attestation }) => {
        const a = await this.trouver(attestation);
        const { nom, prenom, matricule, codeFamille, observationIDP } = a.beneficiary;
        return {
          id: a.id,
          reference: referenceDe(a),
          etat: etatAffiche(a, dateAujourdhuiAntananarivo()),
          beneficiaire: `${nom} ${prenom}`,
          lien: LIENS[codeFamille],
          matricule,
          observationPersonne: observationIDP,
          observationMatricule: a.libelles?.agent?.observationMatricule ?? null,
          prestataire: a.libelles?.prestataire ?? null,
          ville: a.libelles?.lieu ?? null,
          prestation: a.naturePrestation,
          service: a.servicePrestataire,
          datePEC: jour(a.datePEC),
          demandeeLe: jourLocal(a.createdAt),
          valideeLe: a.dateValidation && jourLocal(a.dateValidation),
          expireLe: jour(a.dateExpiration),
          utiliseeLe: jour(a.dateUtilisation),
          refuseeLe: a.dateRefus && jourLocal(a.dateRefus),
          motifRefus: a.motifRefus,
          explicationRefus: a.explicationRefus,
        };
      },
    }),

    consultation<AttestationArgs>({
      nom: 'afficher_attestation',
      titre: 'Afficher une attestation, son aperçu et son PDF',
      description: 'Affiche à l’utilisateur la fiche d’une attestation avec les boutons Voir, Télécharger et Imprimer. Pour « montre », « ouvre », « imprime », « le PDF de ». Tu ne reçois pas le contenu.',
      parametres: schema({ attestation: entier('Numéro sans l’année : 412 pour « 2026 - 412 ».') }),
      champs: [champAttestation('Quelle attestation ?')],
      dto: AttestationArgs,
      permissions: [DROITS.lire],
      document: ({ attestation }) => ({ type: 'attestation', attestation }),
      executer: async ({ attestation }) => ({ reference: referenceDe(await this.attestations.findById(attestation)) }),
    }),

    consultation<PeriodeMoisQueryDto>({
      nom: 'afficher_journal',
      titre: 'Exporter le journal des actions en PDF',
      description: 'Affiche à l’utilisateur le bouton qui télécharge le journal d’une période en PDF. Tu ne reçois pas le contenu.',
      parametres: schema(PERIODE),
      champs: [CHAMP_PERIODE],
      dto: PeriodeMoisQueryDto,
      permissions: [journal.lire],
      document: ({ du, au }) => ({ type: 'journal', du, au }),
      executer: async ({ du, au }) => {
        periodeMois(du, au);
        return { du, au };
      },
    }),

    consultation<object>({
      nom: 'lister_motifs_refus',
      titre: 'Voir les motifs de refus',
      description: 'Motifs de refus déjà utilisés, avec le nombre d’attestations refusées pour chacun.',
      parametres: schema({}),
      champs: [],
      dto: Object,
      permissions: [DROITS.rejeter],
      executer: async () => ({ motifs: (await this.lecture.listerMotifsRefus()).map(({ libelle, utilisations }) => ({ libelle, utilisations })) }),
    }),

    action<DemanderAttestationArgs>({
      nom: 'demander_attestation',
      titre: 'Demander une attestation',
      description: '',
      champs: this.champsDemande(false, async ({ prestataireID }) => prestataireID as number | undefined),
      dto: DemanderAttestationArgs,
      permissions: [DROITS.creer],
      consulte: [DROITS.lire, beneficiaires.lire, prestataires.lire, lieux.lire],
      route: 'POST /attestations',
      libelleJournal: 'Création d’une attestation de prise en charge',
      preparer: async ({ idpBeneficiaire, prestataireID, prestationID, datePEC, servicePrestataire }) => {
        const [personne, prestataire] = await Promise.all([this.beneficiaires.findByIdp(idpBeneficiaire), this.prestataires.findById(prestataireID)]);
        const prestation = await surChamp('prestationID', () => choisirPrestation(prestataire, prestationID));
        await surChamp('datePEC', () => this.attestations.assertPasDeDoublon({ idpBeneficiaire, prestataireID, datePEC, ...prestation }));
        return {
          titre: 'Demander une attestation',
          lignes: [
            { champ: 'Personne', apres: decrire(personne) },
            { champ: 'Prestataire', apres: await this.nommerPrestataire(prestataire) },
            { champ: 'Prestation', apres: prestation.naturePrestation },
            { champ: 'Date', apres: enClair(jour(datePEC)!) },
            ...(servicePrestataire ? [{ champ: 'Service', apres: servicePrestataire }] : []),
          ],
        };
      },
      executer: async (demande) => {
        const creee = await this.attestations.findById(await this.creation.execute(demande));
        return `C’est fait : l’attestation ${referenceDe(creee)} est demandée pour ${nomComplet(creee.beneficiary)}. Elle attend une validation.`;
      },
    }),

    action<ModifierAttestationArgs>({
      nom: 'modifier_attestation',
      titre: 'Modifier une attestation',
      description: '',
      champs: [
        champAttestation('Quelle attestation ?', ['EN_ATTENTE']),
        ...this.champsDemande(true, async ({ prestataireID, attestation }) =>
          (prestataireID ?? (attestation && (await this.attestations.findById(Number(attestation))).prestataireID)) as number | undefined),
      ],
      dto: ModifierAttestationArgs,
      permissions: [DROITS.modifier],
      consulte: [DROITS.lire, beneficiaires.lire, prestataires.lire, lieux.lire],
      route: 'PATCH /attestations/:id',
      libelleJournal: 'Modification d’une attestation de prise en charge',
      actuels: async ({ attestation }) => {
        const a = await this.trouver(Number(attestation));
        return {
          idpBeneficiaire: `${nomComplet(a.beneficiary)}, matricule ${a.beneficiary.matricule}`,
          prestataireID: this.prestataireDe(a),
          prestationID: a.naturePrestation,
          datePEC: enClair(jour(a.datePEC)!),
          servicePrestataire: a.servicePrestataire ?? '',
        };
      },
      preparer: (demande) => this.preparerModification(demande),
      executer: async (demande, _contexte, version) => {
        const actuelle = await this.attestations.findById(demande.attestation);
        await this.modification.execute(demande.attestation, differences(demande, actuelle), version);
        return `C’est fait : l’attestation ${referenceDe(actuelle)} est modifiée et son PDF est refait.`;
      },
    }),

    action<AttestationArgs>({
      nom: 'valider_attestation',
      titre: 'Valider une attestation',
      description: '',
      champs: [champAttestation('Quelle attestation ?', ['EN_ATTENTE'])],
      dto: AttestationArgs,
      permissions: [DROITS.approuver],
      consulte: [DROITS.lire],
      route: 'PATCH /attestations/:id/approval',
      libelleJournal: 'Validation d’une attestation de prise en charge',
      definitive: true,
      preparer: async ({ attestation }) => {
        const a = await this.trouver(attestation);
        await surChamp('attestation', () => etatAttestation(a.statut).valider());
        return this.dossier('Valider', a, [
          { champ: 'Validité', apres: `Jusqu’au ${enClair(jour(calculerExpiration(new Date(), env.PEC_VALIDITE_JOURS))!)}` },
          { champ: 'À savoir', apres: 'Décision définitive.' },
        ]);
      },
      executer: async ({ attestation }, _contexte, version) => {
        const validee = await this.decision.approve(attestation, version);
        return `C’est fait : l’attestation ${referenceDe(validee)} est validée, jusqu’au ${enClair(jour(validee.dateExpiration)!)}.`;
      },
    }),

    action<RefuserAttestationArgs>({
      nom: 'refuser_attestation',
      titre: 'Refuser une attestation',
      description: '',
      champs: [
        champAttestation('Quelle attestation ?', ['EN_ATTENTE']),
        {
          type: 'texte', nom: 'motif', libelle: 'Motif', question: 'Quel motif ?', longueur: MOTIF_LONGUEUR_MAX,
          indice: 'la raison du refus dite par l’utilisateur, en quelques mots',
          suggestions: async () => (await this.lecture.listerMotifsRefus()).map(({ libelle }) => libelle),
        },
        {
          type: 'texte', nom: 'explication', libelle: 'Explication', question: 'Quelle explication ?', facultatif: true,
          longueur: EXPLICATION_LONGUEUR_MAX, long: true, indice: 'seulement un détail en plus du motif',
        },
      ],
      dto: RefuserAttestationArgs,
      permissions: [DROITS.rejeter],
      consulte: [DROITS.lire],
      route: 'PATCH /attestations/:id/rejection',
      libelleJournal: 'Refus d’une attestation de prise en charge',
      definitive: true,
      preparer: async ({ attestation, motif, explication }) => {
        const a = await this.trouver(attestation);
        await surChamp('attestation', () => etatAttestation(a.statut).refuser());
        // L'API garde la première formulation d'un motif : la carte montre celle qui sera écrite.
        const connu = (await this.lecture.listerMotifsRefus()).find(({ libelle }) => cleTexte(libelle) === cleTexte(motif));
        return this.dossier('Refuser', a, [
          { champ: 'Motif', apres: connu?.libelle ?? motif },
          ...(explication ? [{ champ: 'Explication', apres: explication }] : []),
          { champ: 'À savoir', apres: 'Décision définitive. Le PDF de l’attestation sera supprimé.' },
        ]);
      },
      executer: async ({ attestation, motif, explication }, _contexte, version) => {
        const refusee = await this.decision.reject(attestation, motif, explication, version);
        return `C’est fait : l’attestation ${referenceDe(refusee)} est refusée. Motif : ${refusee.motifRefus}.`;
      },
    }),

    action<UtiliserAttestationArgs>({
      nom: 'simuler_utilisation',
      titre: 'Simuler l’utilisation d’une attestation',
      description: '',
      champs: [
        champAttestation('Quelle attestation ?', ['VALIDEE', 'EXPIREE']),
        { type: 'date', nom: 'dateUtilisation', libelle: 'Date d’utilisation', question: 'Utilisée quel jour ?' },
      ],
      dto: UtiliserAttestationArgs,
      permissions: [DROITS.simuler],
      consulte: [DROITS.lire],
      route: 'PATCH /attestations/:id/utilisation',
      libelleJournal: 'Utilisation simulée d’une attestation de prise en charge',
      definitive: true,
      preparer: async ({ attestation, dateUtilisation }) => {
        const a = await this.trouver(attestation);
        await surChamp('dateUtilisation', () => verifierUtilisation(a, dateUtilisation));
        const depasse = a.dateExpiration !== null && dateUtilisation > a.dateExpiration;
        return this.dossier('Simuler l’utilisation de', a, [
          { champ: 'Validité', apres: a.dateExpiration ? `Jusqu’au ${enClair(jour(a.dateExpiration)!)}` : '—' },
          { champ: 'Date d’utilisation', apres: `${enClair(jour(dateUtilisation)!)}${depasse ? ', après la fin de validité' : ''}` },
          { champ: 'À savoir', apres: 'Une seule fois par attestation. Rien n’est transmis au prestataire.' },
        ]);
      },
      executer: async ({ attestation, dateUtilisation }) => {
        const utilisee = await this.utilisation.execute(attestation, dateUtilisation);
        return `C’est fait : l’attestation ${referenceDe(utilisee)} est notée comme utilisée le ${enClair(jour(utilisee.dateUtilisation)!)}.`;
      },
    }),

    action<ObservationArgs>({
      nom: 'modifier_observation',
      titre: 'Modifier l’observation d’une personne',
      description: '',
      champs: [
        { type: 'personne', nom: 'idpBeneficiaire', libelle: 'Personne', question: 'Quelle personne ?' },
        {
          type: 'texte', nom: 'observationIDP', libelle: 'Observation', question: 'Quelle observation ?', facultatif: true, vidable: true,
          longueur: OBSERVATION_MAX, long: true,
        },
      ],
      dto: ObservationArgs,
      permissions: [beneficiaires.modifier],
      consulte: [beneficiaires.lire],
      route: 'PATCH /beneficiaries/:idp/observation',
      libelleJournal: 'Mise à jour de l’observation d’un bénéficiaire',
      actuels: async ({ idpBeneficiaire }) => ({ observationIDP: (await this.beneficiaires.findByIdp(String(idpBeneficiaire))).observationIDP ?? '' }),
      preparer: async ({ idpBeneficiaire, observationIDP }) => {
        const personne = await this.beneficiaires.findByIdp(idpBeneficiaire);
        const [avant, apres] = [personne.observationIDP ?? '', observationIDP ?? ''];
        if (avant === apres) throw new ValeurRefusee({ observationIDP: avant ? 'C’est déjà l’observation actuelle.' : 'Cette personne n’a pas d’observation.' });
        return {
          titre: `${apres ? 'Modifier' : 'Effacer'} l’observation de ${nomComplet(personne)}`,
          lignes: [
            { champ: 'Personne', apres: decrire(personne) },
            { champ: 'Observation', avant: avant || 'Aucune', apres: apres || 'Aucune' },
          ],
          version: personne.version,
        };
      },
      executer: async ({ idpBeneficiaire, observationIDP }, _contexte, version) => {
        const personne = await this.modificationBeneficiaire.updateObservation(idpBeneficiaire, { observationIDP: observationIDP || null }, version);
        return `C’est fait : l’observation de ${nomComplet(personne)} est ${personne.observationIDP ? 'enregistrée' : 'effacée'}.`;
      },
    }),
  ];

  /** Avec les noms du prestataire et de l'agent, que seule la lecture en liste donne. */
  private async trouver(id: number): Promise<ReadAttestation> {
    const seule = await this.attestations.findById(id);
    return (await this.attestations.findByBeneficiaryIdp(seule.idpBeneficiaire)).find((a) => a.id === id) ?? seule;
  }

  private readonly prestataireDe = ({ libelles }: ReadAttestation) => [libelles?.prestataire, libelles?.lieu].filter(Boolean).join(', ') || '—';

  private async nommerPrestataire({ nom, lieuID }: ReadProvider): Promise<string> {
    return `${nom}, ${(await this.lieux.findById(lieuID)).nom}`;
  }

  /** Dossier à lire avant de décider, comme dans la page. */
  private dossier(verbe: string, a: ReadAttestation, suite: LigneProposition[]): Proposition {
    const matricule = a.libelles?.agent?.observationMatricule;
    const { observationIDP } = a.beneficiary;
    return {
      titre: `${verbe} l’attestation ${referenceDe(a)}`,
      lignes: [
        { champ: 'Personne', apres: decrire(a.beneficiary) },
        { champ: 'Prestataire', apres: this.prestataireDe(a) },
        { champ: 'Prestation', apres: a.naturePrestation },
        { champ: 'Date', apres: enClair(jour(a.datePEC)!) },
        ...(a.servicePrestataire ? [{ champ: 'Service', apres: a.servicePrestataire }] : []),
        { champ: 'Observations', apres: `Matricule : ${matricule || 'aucune'}. Bénéficiaire : ${observationIDP || 'aucune'}` },
        ...suite,
      ],
      version: a.version,
    };
  }

  private async preparerModification(demande: ModifierAttestationArgs): Promise<Proposition> {
    const a = await this.trouver(demande.attestation);
    await surChamp('attestation', () => etatAttestation(a.statut).verifierModifiable());
    const change = differences(demande, a);
    if (Object.keys(change).length === 0) {
      const { attestation: _choisie, ...donnees } = demande;
      const donnes = Object.entries(donnees).filter(([, valeur]) => valeur != null).map(([nom]) => [nom, 'C’est déjà la valeur actuelle.']);
      throw new ValeurRefusee(Object.fromEntries(donnes) as Record<string, string>);
    }
    const [personne, prestataire] = await Promise.all([
      change.idpBeneficiaire ? this.beneficiaires.findByIdp(change.idpBeneficiaire) : a.beneficiary,
      this.prestataires.findById(change.prestataireID ?? a.prestataireID),
    ]);
    const prestation = await surChamp('prestationID', () => changerPrestation(a, prestataire, change.prestationID));
    const datePEC = change.datePEC ?? a.datePEC;
    const { prestationID, naturePrestation } = prestation ?? a;
    await surChamp('datePEC', () =>
      this.attestations.assertPasDeDoublon(
        { idpBeneficiaire: personne.idp, prestataireID: prestataire.id, datePEC, prestationID, naturePrestation }, undefined, a.id,
      ));
    return {
      titre: `Modifier l’attestation ${referenceDe(a)} de ${nomComplet(a.beneficiary)}`,
      lignes: [
        ...(change.idpBeneficiaire ? [{ champ: 'Personne', avant: decrire(a.beneficiary), apres: decrire(personne) }] : []),
        ...(change.prestataireID ? [{ champ: 'Prestataire', avant: this.prestataireDe(a), apres: await this.nommerPrestataire(prestataire) }] : []),
        ...(prestation ? [{ champ: 'Prestation', avant: a.naturePrestation, apres: prestation.naturePrestation }] : []),
        ...(change.datePEC ? [{ champ: 'Date', avant: enClair(jour(a.datePEC)!), apres: enClair(jour(datePEC)!) }] : []),
        ...(change.servicePrestataire ? [{ champ: 'Service', avant: a.servicePrestataire || 'Aucun', apres: change.servicePrestataire }] : []),
        { champ: 'À savoir', apres: 'Le PDF de l’attestation sera refait.' },
      ],
      version: a.version,
    };
  }
}

/** Champs donnés dont la valeur change vraiment. */
function differences({ idpBeneficiaire, prestataireID, prestationID, datePEC, servicePrestataire }: ModifierAttestationArgs, a: ReadAttestation) {
  return {
    ...(idpBeneficiaire && idpBeneficiaire !== a.idpBeneficiaire && { idpBeneficiaire }),
    ...(prestataireID && prestataireID !== a.prestataireID && { prestataireID }),
    ...(prestationID && prestationID !== a.prestationID && { prestationID }),
    ...(datePEC && jour(datePEC) !== jour(a.datePEC) && { datePEC }),
    ...(servicePrestataire && servicePrestataire !== a.servicePrestataire && { servicePrestataire }),
  };
}
