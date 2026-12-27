import { CODES_PERMISSIONS, PERMISSIONS } from '../../securite/permissions/permission-codes.js';
import type { UtilisateurAuthentifie } from '../../auth/auth.types.js';
import type { ReadAttestation } from '../../attestation/types/attestation.types.js';
import { ExecuteurOutilsService } from '../services/executeur-outils.service.js';
import { parametresDe } from '../domain/complement.js';
import { etatAffiche } from '../domain/etat-affiche.js';
import { OutilsConsultation } from './consultation.outils.js';

const avec = (...permissions: string[]): UtilisateurAuthentifie => ({
  id: 7, keycloakId: null, email: null, nom: 'U', actif: true, roles: [], groupes: [], permissions,
});
const admin = avec(...CODES_PERMISSIONS);

const attestation = (id: number, plus: object = {}) => ({
  id, statut: 'EN_ATTENTE', idpBeneficiaire: 'A1', prestataireID: 1, naturePrestation: 'Radiologie',
  beneficiary: { nom: 'RAKOTO', prenom: 'Lala', dateNaissance: new Date('1980-01-01') },
  libelles: { prestataire: 'Clinique du Lac' }, attestationPath: 'pdf/secret.pdf', explicationRefus: 'détail médical',
  createdAt: new Date('2026-12-10T08:00:00Z'), datePEC: new Date('2026-12-28'),
  dateExpiration: null, dateUtilisation: null, motifRefus: null, ...plus,
});
const personne = (nom: string, prenom: string, matricule: number, idp: string) => ({
  nom, prenom, matricule, idp, codeFamille: 'A', dateNaissance: new Date('1980-01-01'), sexe: 'FEMININ', carte: 'carte.png',
});
const prestataire = (id: number, nom: string, lieuID: number, ...prestations: string[]) => ({
  id, nom, lieuID, dateFinConvention: new Date('2027-01-01'), prestations: prestations.map((p, i) => ({ id: i + 1, nom: p })),
  adresse: 'Lot II', nif: 'NIF-1', stat: 'STAT-1', conventionPath: 'convention.pdf',
});

let attestations: object[] = [];
const details = Array.from({ length: 1300 }, (_, i) => ({
  operation: 'Création', element: 'Lieu', designation: `Ville ${i} ${'x'.repeat(200)}`,
  modifications: Array.from({ length: 8 }, (__, c) => ({ champ: `Champ ${c}`, avant: null, apres: 'y'.repeat(200) })),
}));
const lister = vi.fn(async () => ({ total: 21, actions: [{ date: '14/12/2026 10:32', utilisateur: 'U', action: 'Import', details }] }));

const listerNotifications = vi.fn(async () => ({
  notifications: [{ id: '9', titre: 'Nouveau lieu', message: 'Rasoa a ajouté Toliara', acteurNom: 'Rasoa', creeeLe: '2026-12-24T22:30:00Z', statut: 'NON_LUE', payload: { interne: 1 } }],
  curseurSuivant: null,
}));

const { outils } = new OutilsConsultation(
  { findAll: async () => [personne('RAKOTO', 'Hélène', 1042, '1042-A'), personne('RABE', 'Hery', 7, '7-A')] } as never,
  { findAll: async () => [prestataire(1, 'Clinique du Lac', 1, 'Radiologie', 'Échographie'), prestataire(2, 'Pharmacie', 2, 'Médicaments')] } as never,
  { findAll: async () => [{ id: 1, nom: 'Antsirabé' }, { id: 2, nom: 'Toliara' }] } as never,
  { findAll: async () => attestations } as never,
  {} as never,
  { beneficiaire: async () => null } as never,
  { lister } as never,
  { lister: listerNotifications, compterNonLues: async () => 3 } as never,
);
const executeur = new ExecuteurOutilsService(outils);

interface Liste {
  total: number;
  listeComplete: boolean;
  elements: Record<string, unknown>[];
}
/** Même chemin que l'assistant : droits, arguments, puis exécution. */
const appeler = async <T = Liste>(nom: string, bruts: object, complet?: boolean): Promise<T> => {
  const outil = executeur.trouver(nom, admin);
  if (outil.genre !== 'consultation') throw new Error('lecture attendue');
  return (await outil.executer(await executeur.valider(outil, bruts, admin), { utilisateur: admin, complet })) as T;
};

describe('Outils de lecture', () => {
  it('sont huit, sans aucune action, avec des schémas stricts', () => {
    expect(outils).toHaveLength(8);
    for (const outil of outils) {
      if (outil.genre !== 'consultation') throw new Error('lecture attendue');
      const { nom, titre, parametres } = outil;
      expect(nom).toMatch(/^[a-z_]{1,64}$/);
      expect(titre).toMatch(/^[A-Z]/);
      expect(parametres.required).toEqual(Object.keys(parametres.properties));
    }
  });

  it('ont un moyen de saisie pour chaque paramètre, obligatoire comme dans le schéma', () => {
    for (const outil of outils) {
      if (outil.genre !== 'consultation') throw new Error('lecture attendue');
      const proprietes = outil.parametres.properties as Record<string, { type: string | string[] }>;
      const saisis = outil.champs.flatMap(parametresDe);
      expect([...saisis, ...Object.keys(outil.defauts ?? {})].sort()).toEqual(Object.keys(proprietes).sort());
      for (const champ of outil.champs) {
        for (const nom of parametresDe(champ)) expect([nom, Array.isArray(proprietes[nom].type)]).toEqual([nom, champ.facultatif ?? false]);
      }
    }
  });

  it('suivent les droits des pages', () => {
    const permis = (...droits: string[]) =>
      executeur.repartir(avec(...droits)).filter(({ manquants }) => !manquants.length).map(({ outil }) => outil.nom);
    expect(permis(PERMISSIONS.journal.lire)).toEqual(['resumer_journal', 'lire_journal']);
    expect(permis(PERMISSIONS.statistiques.lire)).toEqual(['statistiques_attestations']);
    expect(permis(PERMISSIONS.prestataires.lire)).toEqual([]);
    expect(permis(PERMISSIONS.prestataires.lire, PERMISSIONS.lieux.lire)).toEqual(['rechercher_prestataires']);
  });
});

it('lit les notifications de l’utilisateur seulement, sans donnée interne', async () => {
  expect(await appeler('lire_notifications', { statut: 'NON_LUE' })).toEqual({
    nonLues: 3, listeComplete: true,
    notifications: [{ titre: 'Nouveau lieu', message: 'Rasoa a ajouté Toliara', auteur: 'Rasoa', date: '2026-12-25', lue: false }],
  });
  expect(listerNotifications).toHaveBeenCalledWith(7, { statut: 'NON_LUE', taille: 20 });
});

describe('Recherches', () => {
  it('trouve une personne sans accents, dans n’importe quel ordre, sans donnée superflue', async () => {
    expect(await appeler('rechercher_personnes', { recherche: 'helene rakoto' })).toEqual({
      total: 1, listeComplete: true,
      elements: [{ nom: 'RAKOTO', prenom: 'Hélène', idp: '1042-A', matricule: 1042, type: 'A' }],
    });
    expect((await appeler('rechercher_personnes', { recherche: '1042' })).total).toBe(1);
    expect((await appeler('rechercher_personnes', { recherche: 'inconnu' })).total).toBe(0);
  });

  it('ne renvoie pas tout pour une recherche sans lettre ni chiffre', async () => {
    expect((await appeler('rechercher_personnes', { recherche: '???' })).total).toBe(0);
    expect((await appeler('rechercher_prestataires', { nom: '?' })).total).toBe(0);
  });

  it('croise nom, ville et prestation d’un prestataire', async () => {
    expect((await appeler('rechercher_prestataires', { nom: null, ville: 'antsirabe', prestation: 'echographie' })).elements).toEqual([
      { id: 1, nom: 'Clinique du Lac', ville: 'Antsirabé', finConvention: '2027-01-01', convention: expect.any(String), prestations: [{ id: 1, nom: 'Radiologie' }, { id: 2, nom: 'Échographie' }] },
    ]);
    expect((await appeler('rechercher_prestataires', { ville: 'Toliara', prestation: 'radiologie' })).total).toBe(0);
    expect((await appeler('rechercher_prestataires', {})).total).toBe(2);
  });

  it('coupe à 30 lignes en gardant le total exact, sauf pour une liste complète', async () => {
    attestations = Array.from({ length: 40 }, (_, i) => attestation(i + 1));
    const liste = await appeler('rechercher_attestations', {});
    expect([liste.total, liste.listeComplete, liste.elements.length]).toEqual([40, false, 30]);
    const complete = await appeler('rechercher_attestations', {}, true);
    expect([complete.total, complete.listeComplete, complete.elements.length]).toEqual([40, true, 40]);
  });
});

describe('Suivi des attestations', () => {
  it('déduit « utilisée » et « expirée » des dates', () => {
    const etat = (plus: object) => etatAffiche(attestation(1, plus) as unknown as ReadAttestation, '2026-12-25');
    const validee = { statut: 'VALIDEE', dateExpiration: new Date('2026-12-25') };
    expect(etat({})).toBe('EN_ATTENTE');
    expect(etat({ statut: 'REFUSEE' })).toBe('REFUSEE');
    expect(etat(validee)).toBe('VALIDEE'); // dernier jour : encore valable
    expect(etat({ ...validee, dateExpiration: new Date('2026-12-24') })).toBe('EXPIREE');
    expect(etat({ ...validee, dateExpiration: new Date('2026-12-24'), dateUtilisation: new Date('2026-12-26') })).toBe('UTILISEE');
  });

  it('donne le jour d’Antananarivo et filtre sur ses mois', async () => {
    attestations = [attestation(1, { createdAt: new Date('2026-11-30T22:30:00Z') }), attestation(2, { createdAt: new Date('2026-11-30T20:59:59Z') })];
    const decembre = await appeler('rechercher_attestations', { du: '2026-12', au: '2026-12' });
    expect(decembre.elements).toEqual([{
      id: 1, reference: '2026 - 001', etat: 'EN_ATTENTE', beneficiaire: 'RAKOTO Lala', prestataire: 'Clinique du Lac', prestation: 'Radiologie',
      demandeeLe: '2026-12-01', datePEC: '2026-12-28', expireLe: null, motifRefus: null,
    }]);
    // Un seul mois donné vaut pour les deux.
    expect((await appeler('rechercher_attestations', { du: '2026-11' })).elements.map(({ id }) => id)).toEqual([2]);
  });

  it('combine état, personne et prestataire', async () => {
    attestations = [attestation(1), attestation(2, { idpBeneficiaire: 'B1' }), attestation(3, { prestataireID: 9 }), attestation(4, { statut: 'REFUSEE' })];
    const liste = await appeler('rechercher_attestations', { etat: 'EN_ATTENTE', idpBeneficiaire: 'A1', prestataireID: 1 });
    expect(liste.elements.map(({ id }) => id)).toEqual([1]);
  });

  it('refuse une période ou une personne incorrecte', async () => {
    await expect(appeler('rechercher_attestations', { du: '2025-01', au: '2026-12' })).rejects.toThrow('limitée à 12 mois');
    await expect(appeler('statistiques_attestations', { du: '2026-13', au: '2026-12' })).rejects.toThrow();
    await expect(appeler('statistiques_beneficiaire', { idpBeneficiaire: 'X', du: '2026-12', au: '2026-12' })).rejects.toThrow('introuvable');
  });
});

describe('Détail du journal', () => {
  it('condense une action qui touche beaucoup de lignes', async () => {
    const page = await appeler<{ pages: number; actions: { elementsTouches: number; premiers: { element: string; modifications: string[] }[] }[] }>(
      'lire_journal', { du: '2026-12', au: '2026-12', page: 2 },
    );
    expect(lister).toHaveBeenCalledWith('2026-12', '2026-12', 2, 10);
    expect(page.pages).toBe(3);
    const [action] = page.actions;
    expect([action.elementsTouches, action.premiers.length, action.premiers[0].modifications.length]).toEqual([1300, 3, 5]);
    expect(action.premiers[0].modifications[0]).toBe(`Champ 0 : — → ${'y'.repeat(80)}…`);
    expect(JSON.stringify(page).length).toBeLessThan(3000);
  });
});
