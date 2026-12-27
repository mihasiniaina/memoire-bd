import type { UtilisateurAuthentifie } from '../../auth/auth.types.js';
import { CODES_PERMISSIONS, PERMISSIONS } from '../../securite/permissions/permission-codes.js';
import { garderValeurs, lireDemande, preparerAction, texteDemande, texteReponse } from '../domain/complement.js';
import type { OutilConsultation } from '../domain/outil.js';
import { OutilsConsultation } from '../outils/consultation.outils.js';
import { ComplementsService } from './complements.service.js';
import { ExecuteurOutilsService } from './executeur-outils.service.js';

const avec = (...permissions: string[]): UtilisateurAuthentifie => ({
  id: 7, keycloakId: null, email: null, nom: 'U', actif: true, roles: [], groupes: [], permissions,
});
const admin = avec(...CODES_PERMISSIONS);
const personne = (nom: string, prenom: string, matricule: number, idp: string) => ({ nom, prenom, matricule, idp, codeFamille: 'A' });
const prestataire = (id: number, nom: string, lieuID: number, ...prestations: string[]) => ({
  id, nom, lieuID, dateFinConvention: new Date('2027-01-01'), prestations: prestations.map((p, i) => ({ id: i + 1, nom: p })),
});
const { outils } = new OutilsConsultation(
  { findAll: async () => [personne('RABE', 'Jean', 12, '12-A'), personne('RABE', 'Marie', 47, '47-A')] } as never,
  { findAll: async () => [prestataire(1, 'Clinique du Lac', 1, 'Radiologie', 'Échographie'), prestataire(2, 'Pharmacie', 1, 'Radiologie')] } as never,
  { findAll: async () => [{ id: 1, nom: 'Antsirabé' }, { id: 2, nom: 'Toliara' }] } as never,
  {} as never, {} as never, {} as never, {} as never, {} as never,
);
const complements = new ComplementsService(new ExecuteurOutilsService(outils));
const outil = (nom: string) => outils.find((o) => o.nom === nom) as OutilConsultation<never>;
const demander = (nom: string, valeurs: object, facultatifs: string[] = [], qui = admin) =>
  complements.demander(outil(nom), garderValeurs(valeurs), facultatifs, qui);
const verifier = (nom: string, valeurs: object) => complements.verifier(outil(nom), garderValeurs(valeurs), admin);
const refus = (nom: string, valeurs: object) => verifier(nom, valeurs).then(() => null, (e) => e.response.champs);

describe('Ce qui manque', () => {
  it('garde la période comprise et cherche le nom donné à la place d’un identifiant', async () => {
    const complement = await demander('statistiques_beneficiaire', { idpBeneficiaire: 'Rabe', du: '2026-12', au: '2026-12' });
    expect(complement.erreurs).toBeUndefined(); // un nom à chercher n'est pas une faute
    expect(complement).toMatchObject({
      demandes: ['idpBeneficiaire'], valeurs: { du: '2026-12', au: '2026-12' },
      libelles: { periode: 'décembre 2026' }, recherches: { idpBeneficiaire: 'Rabe' },
    });
    expect(texteDemande(complement)).toBe('Informations demandées pour « Voir les prestations d’une personne » : Personne.\nPériode : décembre 2026');
  });

  it('reconnaît un identifiant exact, et n’affiche rien quand tout est connu', async () => {
    expect(await demander('statistiques_beneficiaire', { idpBeneficiaire: '12-A' })).toMatchObject({
      demandes: ['periode'], libelles: { idpBeneficiaire: 'RABE Jean, matricule 12' },
    });
    expect((await demander('statistiques_beneficiaire', { idpBeneficiaire: '12-A', du: '2026-12' })).demandes).toEqual([]);
    expect((await demander('rechercher_attestations', {})).demandes).toEqual([]); // tout est facultatif
  });

  it('reconnaît un nom complet s’il est seul à le porter', async () => {
    expect(await demander('statistiques_beneficiaire', { idpBeneficiaire: 'marie rabe', du: '2026-12' })).toMatchObject({
      demandes: [], valeurs: { idpBeneficiaire: '47-A' }, libelles: { idpBeneficiaire: 'RABE Marie, matricule 47' },
    });
    expect((await demander('rechercher_attestations', { prestataireID: 'clinique du lac' })).valeurs).toEqual({ prestataireID: 1 });
    expect((await demander('rechercher_attestations', { prestataireID: 'clinique' })).recherches).toEqual({ prestataireID: 'clinique' });
  });

  it('redemande une valeur inventée ou fausse au lieu de l’ignorer', async () => {
    expect(await demander('resumer_journal', { du: '2026-13', au: '2026-12' })).toMatchObject({ demandes: ['periode'], valeurs: {} });
    expect(await demander('rechercher_attestations', { etat: 'PERDUE', prestataireID: '99' })).toMatchObject({
      demandes: ['etat', 'prestataireID'], recherches: { prestataireID: '99' }, erreurs: { etat: '« PERDUE » n’est pas dans la liste.' },
    });
  });

  it('propose les facultatifs demandés, avec les valeurs qui existent', async () => {
    const complement = await demander('rechercher_prestataires', { prestation: 'echographie' }, ['ville', 'inconnu']);
    expect(complement).toMatchObject({ demandes: ['ville'], valeurs: { prestation: 'Échographie' } });
    expect(complement.champs.map(({ options }) => options?.map(({ libelle }) => libelle))).toEqual([undefined, ['Antsirabé'], ['Échographie', 'Radiologie'], ['En cours', 'Expire bientôt', 'Expirée']]);
    expect((await demander('rechercher_attestations', {}, ['du'])).demandes).toEqual(['periode']);
  });

  it('ne cherche pas une personne sans le droit de la consulter', async () => {
    const complement = await demander('statistiques_beneficiaire', { idpBeneficiaire: '12-A' }, [], avec(PERMISSIONS.statistiques.beneficiaires));
    expect(complement).toMatchObject({ demandes: ['idpBeneficiaire', 'periode'], libelles: {} });
  });

  it('lit la demande du modèle sans lui faire confiance', () => {
    const { outil: nom, valeurs, demander: noms } = lireDemande({ outil: 'x', valeurs: [{ parametre: 'du', valeur: ' ' }, { parametre: 'au', valeur: {} }, null, { parametre: 'nom', valeur: 'A' }], demander: [1, 'nom'] });
    expect([nom, garderValeurs(valeurs), noms]).toEqual(['x', { nom: 'A' }, ['nom']]);
    expect(lireDemande({ action: 'creer_lieu' }).outil).toBe('creer_lieu');
    expect(preparerAction([])).toBeNull();
    expect(lireDemande(null)).toEqual({ outil: '', valeurs: {}, demander: [] });
  });
});

describe('Réponse à l’écran', () => {
  it('décrit les choix en clair, avec les identifiants pour la suite', async () => {
    const lu = await verifier('rechercher_attestations', { etat: 'EN_ATTENTE', prestataireID: 1, idpBeneficiaire: '47-A', du: '2025-12', au: '2026-01' });
    expect(lu).toMatchObject({ demandes: [], valeurs: { prestataireID: 1 } });
    expect(texteReponse(lu)).toBe(
      'Suivre les attestations\nÉtat : En attente\nPersonne : RABE Marie, matricule 47 (identifiant 47-A)\nPrestataire : Clinique du Lac, Antsirabé (identifiant 1)\nPériode : décembre 2025 à janvier 2026',
    );
    expect(texteReponse(await verifier('rechercher_attestations', {}))).toBe('Suivre les attestations\nSans critère');
  });

  it('refuse avec un message par champ', async () => {
    expect(await refus('statistiques_beneficiaire', { idpBeneficiaire: 'X' })).toEqual({
      idpBeneficiaire: 'Personne introuvable : choisissez-en une autre.', periode: 'Choisissez une période.',
    });
    expect(await refus('resumer_journal', { du: '2026-12', au: '2026-11' })).toEqual({ periode: 'Le mois de fin doit suivre le mois de début.' });
    expect(await refus('rechercher_personnes', { recherche: 'x'.repeat(101) })).toEqual({ recherche: '100 caractères au plus.' });
    expect(await refus('rechercher_prestataires', { ville: 'Paris' })).toEqual({ ville: '« Paris » n’est pas dans la liste.' });
  });
});
