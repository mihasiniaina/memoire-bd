import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { IsOptional, IsString } from 'class-validator';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PrismaPGlite } from 'pglite-prisma-adapter';
import { PrismaClient } from '../../../generated/prisma/client.js';
import type { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import type { UtilisateurAuthentifie } from '../../auth/auth.types.js';
import { JournalService } from '../../journal/journal.service.js';
import { CODES_PERMISSIONS } from '../../securite/permissions/permission-codes.js';
import { ValeurRefusee } from '../domain/complement.js';
import { action, consultation, type OutilAction } from '../domain/outil.js';
import { ErreurAssistant } from '../domain/erreurs.js';
import { ModeleLangage, type DemandeModele, type ReponseModele } from '../modele/modele.port.js';
import { OutilsConsultation } from '../outils/consultation.outils.js';
import { ActionsService } from './actions.service.js';
import { ComplementsService } from './complements.service.js';
import { ConversationService, type Evenement } from './conversation.service.js';
import { ElementsService } from './elements.service.js';
import { ExecuteurOutilsService } from './executeur-outils.service.js';

const DOSSIER = join(process.cwd(), 'prisma', 'migrations');

/** Une réponse prévue ; `avant` s'exécute pendant l'appel, avec le signal d'arrêt. */
type Reponse = ReponseModele & { texte?: string; avant?: (signal: AbortSignal) => unknown };

/** Modèle scénarisé : renvoie les réponses prévues et garde les demandes reçues. */
class FauxModele extends ModeleLangage {
  scenario: Reponse[] = [];
  demandes: { consigne: string; outils: string[]; messages: string[]; etapes: DemandeModele['etapes'] }[] = [];
  async generer(demande: DemandeModele, surTexte: (t: string) => void, signal: AbortSignal): Promise<ReponseModele> {
    this.demandes.push({
      consigne: demande.consigne,
      outils: demande.outils.map(({ nom }) => nom),
      messages: demande.messages.map(({ texte: contenu }) => contenu),
      etapes: [...demande.etapes],
    });
    const { texte: contenu, avant, ...reponse } = this.scenario.shift()!;
    if (contenu) surTexte(contenu);
    await avant?.(signal);
    return reponse;
  }
}
const appel = (nom: string, arguments_: unknown): Reponse => ({
  brut: [`brut ${nom}`], appels: [{ id: 'a1', nom, arguments: arguments_ }], jetonsEntree: 10, jetonsSortie: 5,
});
const texte = (contenu: string): Reponse => ({ texte: contenu, brut: [], appels: [], jetonsEntree: 10, jetonsSortie: 5 });
const panne = (code: 'INDISPONIBLE' | 'LIMITE_JOUR'): Reponse => ({
  ...texte(''), avant: () => { throw new ErreurAssistant(code); },
});
const utilisateur = (id: number, permissions: readonly string[]): UtilisateurAuthentifie => ({
  id, keycloakId: null, email: null, nom: `U${id}`, actif: true, roles: [], groupes: [], permissions: [...permissions],
});
const admin = utilisateur(7, CODES_PERMISSIONS);
const autre = utilisateur(8, CODES_PERMISSIONS);
const lecteur = utilisateur(8, ['assistant.utiliser', 'journal.lire']);

let db: PGlite;
let prisma: PrismaClient;
let modele: FauxModele;
let conversations: ConversationService;
let actions: ActionsService;
let elements: ElementsService;
let executions = 0;
/** Version de la fiche lue par l'action d'essai. */
let version = new Date(0);

const repondre = async (qui: UtilisateurAuthentifie, id: string, signal = new AbortController().signal) => {
  const evenements: Evenement[] = [];
  await conversations.repondre(qui, id, (e) => evenements.push(e), signal);
  return evenements;
};
const demander = async (qui: UtilisateurAuthentifie, question: string, id?: string) => {
  const conversationId = await conversations.ouvrir(qui, question, id);
  return { conversationId, evenements: await repondre(qui, conversationId) };
};
/** Choix faits à l'écran, comme la route `complements`. */
const completer = async (qui: UtilisateurAuthentifie, id: string, outil: string, valeurs: object, remplace?: string) => {
  const { id: ouverte, complete } = await conversations.completer(qui, id, outil, valeurs, remplace);
  const evenements: Evenement[] = [];
  await conversations.repondre(qui, ouverte, (e) => evenements.push(e), new AbortController().signal, { complete });
  return evenements;
};
const questionsDe = (conversationId: string) =>
  prisma.messageAssistant.count({ where: { conversationId, saisi: true } });

class NomDto {
  @IsString()
  nom!: string;

  @IsOptional() @IsString()
  note?: string;
}

beforeAll(async () => {
  db = new PGlite({ extensions: { btree_gist } });
  for (const migration of readdirSync(DOSSIER).filter((nom) => !nom.endsWith('.toml')).sort()) {
    await db.exec(readFileSync(join(DOSSIER, migration, 'migration.sql'), 'utf8'));
  }
  await db.exec(`SET TIME ZONE 'UTC'`);
  await db.exec(`INSERT INTO utilisateur.utilisateur (id, nom) VALUES (7, 'Andrews R.'), (8, 'Autre'), (9, 'Seul')`);
  prisma = new PrismaClient({ adapter: new PrismaPGlite(db) });
  const service = prisma as unknown as PrismaService;
  const absent = null as never;
  const attestations = {
    findAll: async () => Array.from({ length: 30 }, (_, i) => ({
      id: i + 1, statut: 'EN_ATTENTE', beneficiary: { nom: 'N'.repeat(900), prenom: 'P' }, naturePrestation: 'Radiologie',
      createdAt: new Date(), datePEC: new Date('2026-12-28'), dateExpiration: null, dateUtilisation: null, motifRefus: null,
    })),
  };
  const beneficiaires = { findAll: async () => ['AGT01', 'AGT02'].map((code, i) => ({ nom: 'Rabe', prenom: `P${i}`, idp: `10${i}${code}`, matricule: 100 + i, codeFamille: 'AGT' })) };
  const lecture = new OutilsConsultation(beneficiaires as never, absent, absent, attestations as never, absent, absent, new JournalService(service), absent);
  // Une action d'essai suffit à vérifier la confirmation ; les vraies ont leur propre test.
  const essai = action<NomDto>({
    nom: 'action_essai', titre: 'Action d’essai', description: '', dto: NomDto, route: 'x',
    champs: [{ type: 'texte', nom: 'nom', libelle: 'Nom', question: 'Quel nom ?' }],
    permissions: ['lieux.creer'], consulte: ['lieux.lire'], libelleJournal: 'Essai',
    preparer: async ({ nom }) => {
      if (nom === 'Pris') throw new ValeurRefusee({ nom: '« Pris » existe déjà.' });
      return { titre: 'Essai', lignes: [{ champ: 'Nom', apres: nom }], version: version.toISOString() };
    },
    executer: async () => `Fait ${++executions} fois.`,
  });
  const fiche = consultation<NomDto>({
    nom: 'fiche_essai', titre: 'Fiche d’essai', description: '', dto: NomDto, parametres: { type: 'object', properties: {}, required: [], additionalProperties: false }, permissions: ['lieux.creer'],
    champs: [{ type: 'texte', nom: 'nom', libelle: 'Nom', question: 'Quel nom ?' }],
    executer: async ({ nom }) => {
      if (nom === 'Absent') throw new NotFoundException('Fiche introuvable.');
    },
    document: ({ nom }) => ({ type: 'attestation', attestation: Number(nom) }),
  });
  const decision = action<NomDto>({
    ...(essai as never as OutilAction<NomDto>), nom: 'decision_essai', titre: 'Décision d’essai', definitive: true,
    champs: [
      { type: 'texte', nom: 'nom', libelle: 'Nom', question: 'Quel nom ?' },
      { type: 'texte', nom: 'note', libelle: 'Note', question: 'Quelle note ?', facultatif: true, vidable: true },
    ],
    actuels: async () => ({ note: 'Ancienne' }),
  });
  modele = new FauxModele();
  const executeur = new ExecuteurOutilsService([...lecture.outils, fiche, essai, decision]);
  actions = new ActionsService(service, executeur, { setAction: () => undefined } as never);
  elements = new ElementsService(service, executeur);
  conversations = new ConversationService(service, modele, executeur, actions, elements, new ComplementsService(executeur));
}, 60_000);

beforeEach(() => {
  modele.demandes = [];
  modele.scenario = [];
});

afterAll(async () => {
  await prisma?.$disconnect();
  await db?.close();
});

describe('Réponse à une question', () => {
  it('appelle un outil, rend son résultat au modèle, puis répond', async () => {
    modele.scenario = [{ ...appel('resumer_journal', { du: '2020-01', au: '2020-01' }), texte: 'Je cherche.' }, texte('Aucune action.')];
    const { evenements, conversationId } = await demander(admin, 'Journal de janvier 2020 ?');
    expect(evenements).toEqual([
      { type: 'texte', texte: 'Je cherche.' }, { type: 'outil', nom: 'resumer_journal' }, { type: 'texte', texte: '\n\nAucune action.' },
    ]);
    const [etape] = modele.demandes[1].etapes;
    expect(etape.brut).toEqual(['brut resumer_journal']); // rendu sans modification
    expect(etape.resultats[0]).toMatchObject({ erreur: false, contenu: expect.stringContaining('"total":0') });
    expect(await prisma.messageAssistant.findFirst({ where: { conversationId, role: 'ASSISTANT' } })).toMatchObject({
      texte: 'Je cherche.\n\nAucune action.', saisi: false, jetonsEntree: 20, jetonsSortie: 10,
    });
  });

  it('rend au modèle une erreur d’argument, un outil inconnu et un résultat trop long', async () => {
    modele.scenario = [
      appel('resumer_journal', { du: '2026-13', au: '2026-12' }), appel('inventer', {}), appel('rechercher_attestations', {}), texte('Désolé.'),
    ];
    await demander(admin, 'Journal ?');
    expect(modele.demandes[3].etapes.map(({ resultats: [{ erreur, contenu }] }) => [erreur, contenu])).toEqual([
      [true, 'du doit être au format AAAA-MM.'],
      [true, 'Aucun outil ne s’appelle « inventer ».'],
      [true, 'Résultat trop long : précise la recherche.'],
    ]);
  });

  it('remonte une réponse coupée ou vide sans exécuter ses appels', async () => {
    modele.scenario = [{ ...appel('action_essai', { nom: 'X' }), probleme: 'REPONSE_COUPEE' }];
    await expect(demander(admin, 'x')).rejects.toMatchObject({ code: 'REPONSE_COUPEE' });
    modele.scenario = [{ ...texte(''), jetonsSortie: 0 }];
    await expect(demander(admin, 'x')).rejects.toMatchObject({ code: 'REPONSE_INVALIDE' });
    expect(await prisma.actionAssistant.count()).toBe(0);
  });

  it('arrête une boucle sans fin après 8 appels', async () => {
    modele.scenario = Array.from({ length: 9 }, () => appel('resumer_journal', { du: '2020-01', au: '2020-01' }));
    await expect(demander(admin, 'Boucle')).rejects.toMatchObject({ code: 'TROP_ETAPES' });
    expect(modele.scenario).toHaveLength(1);
  });

  it('s’arrête quand la page se ferme, en gardant le texte reçu', async () => {
    const page = new AbortController();
    modele.scenario = [{ ...appel('resumer_journal', { du: '2020-01', au: '2020-01' }), texte: 'Début', avant: () => page.abort() }, texte('Jamais.')];
    const id = await conversations.ouvrir(admin, 'Long ?');
    await expect(repondre(admin, id, page.signal)).rejects.toThrow();
    expect(modele.scenario).toHaveLength(1);
    expect((await conversations.lire(admin, id)).messages.map(({ texte: t }) => t)).toEqual(['Long ?', 'Début']);
  });
});

describe('Limites et précisions', () => {
  it('ne montre au modèle que les outils permis, et explique le droit manquant', async () => {
    modele.scenario = [appel('statistiques_attestations', { du: '2026-12', au: '2026-12' })];
    const { evenements, conversationId } = await demander(lecteur, 'Statistiques ?');
    expect(modele.demandes[0].outils).toEqual(['resumer_journal', 'lire_journal', 'lire_notifications', 'completer_demande', 'demander_precision', 'signaler_limite', 'creer_element']);
    expect(modele.demandes[0].consigne).toMatch(/Outils interdits à cet utilisateur : .*statistiques_attestations/);
    expect(evenements).toEqual([{ type: 'limite', titre: 'Accès refusé', message: expect.stringContaining('demande un droit que vous n’avez pas : « ') }]);
    // L'explication reste lisible quand on rouvre la conversation.
    expect((await conversations.lire(lecteur, conversationId)).messages.at(-1)!.texte).toContain('Accès refusé');
    expect(conversations.capacites(lecteur).filter(({ droitsManquants }) => !droitsManquants.length)).toHaveLength(3);
  });

  it('donne une seule fonction pour toutes les actions, et rien à qui ne peut rien modifier', async () => {
    modele.scenario = [texte('Bonjour.'), texte('Bonjour.')];
    await demander(admin, 'Bonjour');
    await demander(lecteur, 'Bonjour');
    expect(modele.demandes[0].outils).toContain('preparer_action');
    expect(modele.demandes[0].outils).not.toContain('action_essai');
    expect(modele.demandes[1].outils).not.toContain('preparer_action');
    expect(modele.demandes[1].outils).toContain('creer_element');
  });

  it('renvoie vers la page pour les rôles et les suppressions, avec le lien si elle est accessible', async () => {
    const signaler = async (outil: string, qui: UtilisateurAuthentifie) => {
      modele.scenario = [appel('signaler_limite', { outil, demande: 'x' })];
      return (await demander(qui, 'x')).evenements;
    };
    expect(await signaler('roles', admin)).toEqual([
      { type: 'limite', titre: 'À faire dans « Utilisateurs et droits »', message: expect.stringMatching(/^Pour plus de sécurité, les rôles/), page: 'UTILISATEURS_ET_DROITS' },
    ]);
    expect(await signaler('suppression', admin)).toEqual([expect.objectContaining({ page: 'DEMANDES_SUPPRESSION' })]);
    expect((await signaler('suppression', lecteur))[0]).not.toHaveProperty('page');
    expect(await signaler('constructor', admin)).toEqual([expect.objectContaining({ titre: 'Fonction non disponible' })]);
  });

  it('vérifie la limite annoncée par le modèle avant de l’afficher', async () => {
    modele.scenario = [
      appel('signaler_limite', { outil: 'resumer_journal', demande: 'x' }),
      appel('signaler_limite', { outil: 'aucun', demande: 'envoyer un e-mail' }),
    ];
    const { evenements } = await demander(admin, 'Envoie un e-mail');
    expect(modele.demandes[1].etapes[0].resultats[0]).toMatchObject({ erreur: true, contenu: expect.stringContaining('est permis') });
    expect(modele.demandes[1].etapes[0].brut).toEqual(['brut signaler_limite']);
    expect(evenements.filter(({ type }) => type === 'limite')).toEqual([
      { type: 'limite', titre: 'Fonction non disponible', message: expect.stringContaining('envoyer un e-mail') },
    ]);
  });

  it('refuse une demande hors champ et propose seulement ce qui est permis', async () => {
    modele.scenario = [appel('signaler_limite', { outil: 'hors_champ', demande: 'donner une recette ?' })];
    const { evenements } = await demander(lecteur, 'Une recette ?');
    expect(evenements).toEqual([{ type: 'limite', titre: 'Hors de mon champ d’action', message: expect.stringMatching(/donner une recette\. Rien n’a été fait\. .* : résumer le journal des actions, lire le détail du journal, lire les notifications\.$/) }]);
  });

  it('pose des questions, attend la réponse et s’en souvient', async () => {
    const questions = [{ question: 'Sur quelle période ?', choix: ['Novembre 2026', 'Décembre 2026', 'Décembre 2026 '] }];
    modele.scenario = [
      appel('demander_precision', { questions: [{ question: 'Laquelle ?', choix: ['Une seule'] }] }),
      appel('demander_precision', { questions }),
      texte('Voici novembre.'),
    ];
    const { evenements, conversationId } = await demander(admin, 'Récapitule-moi le journal d’actions');
    expect(modele.demandes[1].etapes[0].resultats[0]).toMatchObject({ erreur: true });
    expect(evenements.filter(({ type }) => type === 'precision')).toEqual([
      { type: 'precision', questions: [{ question: 'Sur quelle période ?', choix: ['Novembre 2026', 'Décembre 2026'] }] },
    ]);
    expect(modele.scenario).toHaveLength(1); // aucun appel de plus avant la réponse

    await demander(admin, 'Novembre 2026', conversationId);
    expect(modele.demandes[2].messages).toEqual([
      'Récapitule-moi le journal d’actions', 'Sur quelle période ?\n- Novembre 2026\n- Décembre 2026', 'Novembre 2026',
    ]);
  });
});

describe('Demande à compléter', () => {
  const periode = { nom: 'periode', type: 'periode', obligatoire: true };

  it('affiche les moyens de compléter, puis lit les données choisies sans que le modèle devine', async () => {
    modele.scenario = [{ ...appel('completer_demande', { outil: 'resumer_journal', valeurs: [], demander: [] }), texte: 'Bien sûr.' }, texte('Aucune action.')];
    const { evenements, conversationId } = await demander(admin, 'Récapitule le journal');
    expect(evenements).toEqual([
      { type: 'texte', texte: 'Bien sûr.' },
      { type: 'complement', complement: expect.objectContaining({ outil: 'resumer_journal', demandes: ['periode'], champs: [expect.objectContaining(periode)] }) },
    ]);
    expect(modele.scenario).toHaveLength(1); // rien de plus avant la réponse

    expect(await completer(admin, conversationId, 'resumer_journal', { du: '2020-01', au: '2020-02' })).toEqual([
      { type: 'outil', nom: 'resumer_journal' }, { type: 'texte', texte: 'Aucune action.' },
    ]);
    const { messages, etapes } = modele.demandes[1];
    expect(etapes).toEqual([]); // un seul appel au modèle
    expect(messages[1]).toBe('Bien sûr.\n\nInformations demandées pour « Résumer le journal des actions » : Période.');
    expect(messages[2]).toMatch(/^Résumer le journal des actions\nPériode : janvier à février 2020\n\n\[Données lues par l’application avec resumer_journal\]\n\{.*"total":0/);

    // Relue : les cartes reviennent, sans la trace écrite pour le modèle ni les données lues.
    const lus = (await conversations.lire(admin, conversationId)).messages;
    expect(lus.map(({ texte: t, complement }) => [t, complement?.demandes])).toEqual([
      ['Récapitule le journal', undefined], ['Bien sûr.', ['periode']],
      ['Résumer le journal des actions\nPériode : janvier à février 2020', []], ['Aucune action.', undefined],
    ]);
    expect(lus[2].complement).toMatchObject({ valeurs: { du: '2020-01', au: '2020-02' }, libelles: { periode: 'janvier à février 2020' } });
  });

  it('demande aussi quand le modèle oublie un paramètre obligatoire, sans perdre ce qu’il a compris', async () => {
    modele.scenario = [appel('lire_journal', { du: null, au: null, page: 1 }), texte('Rien.')];
    const { evenements, conversationId } = await demander(admin, 'Détail du journal');
    expect(evenements).toEqual([{ type: 'complement', complement: expect.objectContaining({ outil: 'lire_journal', demandes: ['periode'] }) }]);
    await completer(admin, conversationId, 'lire_journal', { du: '2020-01', au: '2020-01' });
    expect(modele.demandes[1].messages.at(-1)).toContain('"page":1');
  });

  it('propose tous les choix quand rien n’est dit et que rien n’est obligatoire', async () => {
    modele.scenario = [appel('completer_demande', { outil: 'rechercher_attestations', valeurs: [], demander: [] })];
    const { evenements } = await demander(admin, 'Trouve une attestation');
    const [{ complement }] = evenements as Extract<Evenement, { type: 'complement' }>[];
    expect(complement.demandes).toEqual(complement.champs.map(({ nom }) => nom));
    expect(complement.demandes.length).toBeGreaterThan(1);
  });

  it('ne propose pas de filtre quand la demande suffit déjà', async () => {
    const etat = [{ parametre: 'etat', valeur: 'EN_ATTENTE' }];
    modele.scenario = [appel('completer_demande', { outil: 'rechercher_attestations', valeurs: etat, demander: ['du', 'au'] }), texte('Voici.')];
    await demander(admin, 'Les attestations en attente');
    expect(modele.demandes[1].etapes[0].resultats[0].contenu).toContain('Rien ne manque : appelle rechercher_attestations');
    modele.scenario = [appel('completer_demande', { outil: 'rechercher_attestations', valeurs: etat, demander: ['idpBeneficiaire'] })];
    const { evenements } = await demander(admin, 'Celles en attente de cette personne');
    expect(evenements).toMatchObject([{ type: 'complement', complement: { demandes: ['idpBeneficiaire'] } }]);
  });

  it('reprend le nom que le modèle vient de chercher puis d’oublier, s’il n’y en a qu’un', async () => {
    const mois = [{ parametre: 'du', valeur: '2020-01' }, { parametre: 'au', valeur: '2020-01' }];
    const oubli = appel('completer_demande', { outil: 'statistiques_beneficiaire', valeurs: mois, demander: ['idpBeneficiaire'] });
    const chercher = (recherche: string) => appel('rechercher_personnes', { recherche });
    const recherches = async (...etapes: Reponse[]) => {
      modele.scenario = [...etapes, oubli];
      const { evenements } = await demander(admin, 'Prestations de Rabe');
      return (evenements.at(-1) as Extract<Evenement, { type: 'complement' }>).complement.recherches;
    };
    expect(await recherches(chercher('Rabe'))).toEqual({ idpBeneficiaire: 'Rabe' });
    expect(await recherches(chercher('Rabe'), chercher('Rasoa'))).toEqual({});
  });

  it('refuse un droit absent, une demande déjà complète et un second formulaire', async () => {
    modele.scenario = [appel('completer_demande', { outil: 'statistiques_attestations', valeurs: [], demander: [] })];
    expect((await demander(lecteur, 'Statistiques')).evenements).toEqual([expect.objectContaining({ type: 'limite', titre: 'Accès refusé' })]);

    const mois = [{ parametre: 'du', valeur: '2020-01' }, { parametre: 'au', valeur: '2020-01' }];
    const double = appel('completer_demande', { outil: 'resumer_journal', valeurs: [] });
    modele.scenario = [appel('completer_demande', { outil: 'resumer_journal', valeurs: mois }), { ...double, appels: [...double.appels, { ...double.appels[0], id: 'a2' }] }];
    const { evenements } = await demander(admin, 'Journal');
    expect(modele.demandes[2].etapes[0].resultats[0]).toMatchObject({ erreur: true, contenu: 'Rien ne manque : appelle resumer_journal avec {"du":"2020-01","au":"2020-01"}.' });
    expect(evenements.filter(({ type }) => type === 'complement')).toHaveLength(1);
  });

  it('n’enregistre rien quand un choix est refusé, ou quand la conversation est à un autre', async () => {
    modele.scenario = [texte('Oui.')];
    const { conversationId } = await demander(admin, 'Bonjour');
    const refuse = (valeurs: object, qui = admin, outil = 'resumer_journal') => conversations.completer(qui, conversationId, outil, valeurs);
    await expect(refuse({})).rejects.toMatchObject({ response: { champs: { periode: 'Choisissez une période.' } } });
    await expect(refuse({ du: '2024-01', au: '2026-01' })).rejects.toMatchObject({ response: { champs: { periode: 'La période est limitée à 12 mois.' } } });
    await expect(refuse({ du: '2020-01', au: '2020-01' }, autre)).rejects.toThrow('introuvable');
    await expect(refuse({ du: '2020-01', au: '2020-01' }, lecteur, 'statistiques_attestations')).rejects.toThrow('droit');
    await expect(refuse({ nom: 'Pris' }, admin, 'action_essai')).rejects.toMatchObject({ response: { champs: { nom: '« Pris » existe déjà.' } } });
    expect(await prisma.actionAssistant.count({ where: { conversationId } })).toBe(0);
    expect(await questionsDe(conversationId)).toBe(1);
  });

  it('reprend une réponse en panne sans écrire le choix deux fois', async () => {
    modele.scenario = [texte('Oui.'), panne('INDISPONIBLE'), texte('Rien.')];
    const { conversationId } = await demander(admin, 'Bonjour');
    const choix = { du: '2020-01', au: '2020-01' };
    await expect(completer(admin, conversationId, 'resumer_journal', choix)).rejects.toMatchObject({ code: 'INDISPONIBLE' });
    await completer(admin, conversationId, 'resumer_journal', choix);
    expect(await questionsDe(conversationId)).toBe(2);
  });
});

describe('Document affiché', () => {
  it('montre la fiche, la garde dans la conversation et n’en donne rien au modèle', async () => {
    modele.scenario = [{ ...appel('fiche_essai', { nom: '412' }), texte: 'La voici.' }];
    const { evenements, conversationId } = await demander(admin, 'Montre la 412');
    const document = { type: 'attestation', attestation: 412 };
    expect(evenements).toEqual([{ type: 'texte', texte: 'La voici.' }, { type: 'document', document }]);
    expect(await completer(admin, conversationId, 'fiche_essai', { nom: '7' })).toEqual([{ type: 'document', document: { ...document, attestation: 7 } }]);
    const lus = (await conversations.lire(admin, conversationId)).messages;
    expect(lus.map(({ texte: t, complement, document: d }) => [t, complement?.outil, d?.attestation])).toEqual([
      ['Montre la 412', undefined, undefined], ['La voici.', undefined, undefined], ['', undefined, 412],
      ['Fiche d’essai\nNom : 7', 'fiche_essai', undefined], ['', undefined, 7],
    ]);
    modele.scenario = [texte('Oui.')];
    await demander(admin, 'Merci', conversationId);
    expect(modele.demandes.at(-1)!.messages).toContain('Fiche de l’attestation 412 affichée, avec ses boutons.');
  });

  it('laisse le modèle expliquer un document qui n’existe pas', async () => {
    modele.scenario = [appel('fiche_essai', { nom: 'Absent' }), texte('Elle n’existe pas.')];
    expect((await demander(admin, 'Montre')).evenements.at(-1)).toEqual({ type: 'texte', texte: 'Elle n’existe pas.' });
    expect(modele.demandes[1].etapes[0].resultats[0]).toMatchObject({ erreur: true, contenu: 'Fiche introuvable.' });
  });
});

describe('Décision définitive', () => {
  const deux = (...noms: string[]): Reponse => ({
    ...texte(''),
    appels: noms.map((nom, i) => ({
      id: `a${i}`, nom: 'preparer_action', arguments: { action: 'decision_essai', valeurs: [{ parametre: 'nom', valeur: nom }, { parametre: 'note', valeur: 'n' }] },
    })),
  });

  it('prépare une seule carte, en le disant avant', async () => {
    modele.scenario = [deux('A', 'B', 'C')];
    const { evenements, conversationId } = await demander(admin, 'Valide-les toutes');
    expect(evenements).toEqual([
      { type: 'texte', texte: expect.stringContaining('une par une') }, { type: 'action', action: expect.objectContaining({ lignes: [{ champ: 'Nom', apres: 'A' }] }) },
    ]);
    expect(await prisma.actionAssistant.count({ where: { conversationId } })).toBe(1);
  });

  it('montre la valeur actuelle avant de demander ce qui change, et accepte de l’effacer', async () => {
    modele.scenario = [texte('Oui.')];
    const { conversationId } = await demander(admin, 'Bonjour');
    const [carte] = await completer(admin, conversationId, 'decision_essai', { nom: 'A' });
    expect(carte).toMatchObject({ type: 'complement', complement: { demandes: ['note'], actuels: { note: 'Ancienne' } } });
    expect((await conversations.lire(admin, conversationId)).messages.at(-1)).toMatchObject({ texte: '', complement: { demandes: ['note'] } });
    expect(await completer(admin, conversationId, 'decision_essai', { nom: 'A', note: '' })).toMatchObject([{ type: 'action' }]);
  });
});

describe('Élément interactif', () => {
  const creer = (html: unknown, titre: unknown = 'Liste'): Reponse => ({ ...texte(''), appels: [{ id: 'e', nom: 'creer_element', arguments: { titre, html } }] });
  const ouvrir = async () => {
    modele.scenario = [creer('<p>1</p>')];
    const { conversationId, evenements } = await demander(admin, 'Aide-moi à trier');
    return { conversationId, evenements, id: (evenements.at(-1) as Extract<Evenement, { type: 'element' }>).element.id };
  };

  it('s’ouvre sans second appel, se relit, et part au modèle seulement s’il est ouvert', async () => {
    const { conversationId, evenements, id } = await ouvrir();
    const annonce = '« Liste » est ouvert à côté de la conversation.';
    expect(evenements).toEqual([{ type: 'texte', texte: annonce }, { type: 'element', element: { id, titre: 'Liste', creeLe: expect.any(Date) } }]);
    expect(modele.demandes).toHaveLength(1);
    expect(await conversations.lire(admin, conversationId)).toMatchObject({ messages: [{}, { texte: annonce }], elements: [{ id }] });
    modele.scenario = [texte('Oui.'), creer('<p>2</p>')];
    await demander(admin, 'Merci', conversationId);
    expect(modele.demandes[1].messages.join('\n')).not.toContain('<p>1</p>');
    await conversations.ouvrir(admin, 'Ajoute la ville', conversationId);
    await conversations.repondre(admin, conversationId, () => undefined, new AbortController().signal, { elementOuvert: id });
    expect(modele.demandes[2].messages.at(-1)).toContain('[Élément ouvert à l’écran : « Liste »]\n<p>1</p>');
    expect((await conversations.lire(admin, conversationId)).elements).toHaveLength(2);
    expect((await elements.lire(id, admin)).html).toBe('<p>1</p>');
    await expect(elements.lire(id, lecteur)).rejects.toThrow('Élément introuvable.');
  });

  it('rend au modèle un élément vide, trop long ou avec un attribut que le cadre refuse', async () => {
    modele.scenario = [creer(''), creer('x'.repeat(40_001)), creer('<button class="a" onclick="f()">x</button>'), creer('<p>condition = 1</p>')];
    const { evenements, conversationId } = await demander(admin, 'Aide-moi');
    expect(evenements.filter(({ type }) => type === 'element')).toHaveLength(1);
    expect(modele.demandes.slice(1).map(({ etapes }, i) => etapes[i].resultats[0].contenu)).toEqual([
      expect.stringContaining('obligatoires'), expect.stringContaining('trop long'), expect.stringContaining('addEventListener'),
    ]);
    expect((await conversations.lire(admin, conversationId)).elements).toHaveLength(1);
  });

  it('rend au modèle un élément qui ouvre une fenêtre, ou qui recopie ce qu’il vient de lire', async () => {
    const lecture: Reponse = { ...texte(''), appels: [{ id: 'l', nom: 'resumer_journal', arguments: { du: '2026-11', au: '2026-11' } }] };
    modele.scenario = [creer('<script>alert("x")</script>'), lecture, creer('<p>Total : 507</p>'), creer('<script type="module">const lu = await assistant.lire("resumer_journal", {}); this.confirm(1);</script>')];
    const { evenements } = await demander(admin, 'Tableau du journal');
    expect(evenements.filter(({ type }) => type === 'element')).toHaveLength(1);
    const rendus = modele.demandes.at(-1)!.etapes.map(({ resultats }) => resultats[0].contenu);
    expect([rendus[0], rendus[2]]).toEqual([expect.stringContaining('alert, confirm et prompt'), expect.stringContaining('assistant.lire')]);
  });

  it('rend au modèle un élément qui relit les données mais en garde une copie', async () => {
    const connus = { lus: [JSON.stringify({ total: 509, annee: 2026, parUtilisateur: [{ nom: 'Rabe Jean', nombre: 488 }, { nom: 'Rasoa Marie', nombre: 366 }] })], dits: 'Le journal de Rasoa Marie' };
    const lire = '<script>await assistant.lire("resumer_journal")</script>';
    const { conversationId } = await ouvrir();
    const essayer = (html: string) => elements.creer(conversationId, { titre: 'T', html }, connus);
    await expect(essayer(`<b>509</b><td>Rabe Jean</td>${lire}`)).rejects.toThrow('(509, Rabe Jean)');
    await expect(essayer(`${lire}<script>const d = [509, 488, 366];</script>`)).rejects.toThrow('recopiées');
    // Ce que l'utilisateur a écrit, une année, un commentaire ou un identifiant pour lire la fiche restent permis.
    await essayer(`<h2>Rasoa Marie, 2026</h2><!-- 509 -->${lire}<script>const seuil = 488;</script>`);
  });

  it('prépare une carte, ou demande ce qui manque et le garde, sans jamais exécuter', async () => {
    const { conversationId } = await ouvrir();
    const avant = executions;
    expect(await conversations.preparer(admin, conversationId, 'action_essai', { nom: 'A' })).toMatchObject({ action: { statut: 'EN_ATTENTE' }, complement: undefined });
    const { action: rien, complement } = await conversations.preparer(admin, conversationId, 'decision_essai', { nom: 'A' });
    expect([rien, complement]).toMatchObject([undefined, { demandes: ['note'] }]);
    expect((await conversations.lire(admin, conversationId)).messages.at(-1)).toMatchObject({ texte: '', complement: { demandes: ['note'] } });
    expect(executions).toBe(avant);
  });

  it('refuse une lecture comme action, un droit absent, la conversation d’un autre ou occupée', async () => {
    const { conversationId } = await ouvrir();
    await expect(conversations.preparer(admin, conversationId, 'fiche_essai', { nom: '1' })).rejects.toThrow('n’est pas une action');
    await expect(conversations.preparer(lecteur, conversationId, 'action_essai', { nom: 'A' })).rejects.toThrow('introuvable');
    modele.scenario = [texte('Oui.')];
    const autre = (await demander(lecteur, 'Bonjour')).conversationId;
    await expect(conversations.preparer(lecteur, autre, 'action_essai', { nom: 'A' })).rejects.toThrow(ForbiddenException);
    await expect(elements.donnees('action_essai', { nom: 'A' }, admin)).rejects.toThrow('ne lit pas de données');
    await conversations.ouvrir(admin, 'Encore', conversationId);
    await expect(conversations.preparer(admin, conversationId, 'action_essai', { nom: 'A' })).rejects.toThrow('répond déjà');
  });
});

describe('Demandes simultanées et reprises', () => {
  it('refuse une seconde question pendant la réponse, sans l’enregistrer', async () => {
    modele.scenario = [texte('Un.'), texte('Deux.')];
    const { conversationId } = await demander(admin, 'Une');
    const envois = await Promise.allSettled([
      conversations.ouvrir(admin, 'Deux', conversationId), conversations.ouvrir(admin, 'Trois', conversationId),
    ]);
    expect(envois.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
    expect((envois.find(({ status }) => status === 'rejected') as PromiseRejectedResult).reason.message).toBe('L’assistant répond déjà dans cette conversation.');
    expect(await questionsDe(conversationId)).toBe(2);
    await repondre(admin, conversationId);
    await expect(conversations.ouvrir(admin, 'Quatre', conversationId)).resolves.toBe(conversationId); // libérée
  });

  it('reprend la question restée sans réponse au lieu de l’écrire deux fois', async () => {
    const id = await conversations.ouvrir(admin, 'Combien ?');
    modele.scenario = [panne('INDISPONIBLE'), panne('LIMITE_JOUR'), texte('Trois.'), texte('Encore trois.')];
    await expect(repondre(admin, id)).rejects.toMatchObject({ code: 'INDISPONIBLE' });
    await expect(demander(admin, 'Combien ?', id)).rejects.toMatchObject({ code: 'LIMITE_JOUR' });
    await demander(admin, 'Combien ?', id);
    expect(modele.demandes[2].messages).toEqual(['Combien ?']);
    expect(await prisma.messageAssistant.count({ where: { conversationId: id } })).toBe(2);
    // Une fois la réponse reçue, reposer la même question est une vraie question.
    await demander(admin, 'Combien ?', id);
    expect(await questionsDe(id)).toBe(2);
  });

  it('n’impose aucune limite de questions par personne', async () => {
    modele.scenario = [texte('Oui.')];
    const { conversationId } = await demander(admin, 'Première');
    await prisma.messageAssistant.createMany({
      data: Array.from({ length: 200 }, () => ({ conversationId, role: 'UTILISATEUR' as const, saisi: true, texte: 'q' })),
    });
    modele.scenario = [texte('Toujours là.')];
    await demander(admin, 'Encore', conversationId);
    expect(modele.demandes[1].messages).toHaveLength(20); // seuls les derniers messages sont relus
  });

  it('arrête la réponse, sans erreur, quand la conversation est supprimée', async () => {
    const id = await conversations.ouvrir(admin, 'À supprimer');
    modele.scenario = [{
      ...texte('Début'),
      avant: async (signal) => {
        await conversations.supprimer(admin, id);
        signal.throwIfAborted();
      },
    }];
    expect(await repondre(admin, id)).toEqual([{ type: 'texte', texte: 'Début' }]);
    expect(await prisma.messageAssistant.count({ where: { conversationId: id } })).toBe(0);
  });
});

describe('Conversations', () => {
  it('sont privées : lire, continuer, modifier, supprimer ou réserver celle d’un autre est refusé', async () => {
    modele.scenario = [texte('Oui.')];
    const { conversationId } = await demander(admin, 'Privée');
    for (const essai of [
      () => conversations.lire(autre, conversationId), () => conversations.ouvrir(autre, 'x', conversationId),
      () => conversations.modifier(autre, conversationId, { titre: 'X' }), () => conversations.supprimer(autre, conversationId),
    ]) await expect(essai()).rejects.toThrow('introuvable');
    await expect(conversations.ouvrir(admin, 'Suite', conversationId)).resolves.toBe(conversationId);
  });

  it('renomme, épingle, cherche et pagine ses propres conversations', async () => {
    const seul = utilisateur(9, CODES_PERMISSIONS);
    await prisma.conversationAssistant.createMany({
      data: Array.from({ length: 31 }, (_, i) => ({ utilisateurId: 9, titre: `Titre ${i}`, activeLe: new Date(2000, 0, i + 1) })),
    });
    const premiere = await conversations.lister(seul);
    expect(premiere.conversations).toHaveLength(30);
    expect([premiere.conversations[0].titre, premiere.suite]).toEqual(['Titre 30', true]);
    const { conversations: [ancienne], suite } = await conversations.lister(seul, '', 2);
    expect([ancienne.titre, suite]).toEqual(['Titre 0', false]); // de l'an 2000 : rien n'expire

    expect(await conversations.modifier(seul, ancienne.id, { titre: 'Clinique' })).toMatchObject({ titre: 'Clinique', epinglee: false, activeLe: ancienne.activeLe });
    expect(await conversations.modifier(seul, ancienne.id, { epinglee: true })).toMatchObject({ titre: 'Clinique', epinglee: true });
    expect((await conversations.lister(seul)).conversations[0].id).toBe(ancienne.id);

    await prisma.messageAssistant.create({ data: { conversationId: ancienne.id, role: 'ASSISTANT', texte: 'Radiologie validée' } });
    expect((await conversations.lister(seul, 'RADIO')).conversations.map(({ id }) => id)).toEqual([ancienne.id]);
    expect((await conversations.lister(admin, 'Clinique')).conversations).toEqual([]);
    await expect(conversations.modifier(admin, ancienne.id, { titre: 'X' })).rejects.toThrow('introuvable');
    await conversations.supprimer(seul, ancienne.id);
    expect(await prisma.messageAssistant.count({ where: { conversationId: ancienne.id } })).toBe(0);
  });
});

describe('Confirmation d’une action', () => {
  const carteDe = (evenements: Evenement[]) => (evenements.find(({ type }) => type === 'action') as Extract<Evenement, { type: 'action' }>).action;
  const demande = (nom?: string) => appel('preparer_action', { action: 'action_essai', valeurs: nom ? [{ parametre: 'nom', valeur: nom }] : [] });
  const proposer = async () => {
    modele.scenario = [demande('X')];
    const { evenements, conversationId } = await demander(admin, 'Essai');
    return { conversationId, carte: carteDe(evenements) };
  };

  it('demande ce qui manque, puis affiche la carte sans rappeler le modèle', async () => {
    modele.scenario = [demande()];
    const { evenements, conversationId } = await demander(admin, 'Essai');
    expect(evenements).toEqual([{ type: 'complement', complement: expect.objectContaining({ genre: 'action', demandes: ['nom'] }) }]);
    const carte = carteDe(await completer(admin, conversationId, 'action_essai', { nom: 'Y' }));
    expect(carte).toMatchObject({ statut: 'EN_ATTENTE', lignes: [{ champ: 'Nom', apres: 'Y' }], complement: { valeurs: { nom: 'Y' }, demandes: [] } });
    expect([modele.demandes.length, executions]).toEqual([1, 0]);
  });

  it('dit pourquoi une valeur est refusée, avant la carte', async () => {
    modele.scenario = [demande('Pris')];
    const { evenements } = await demander(admin, 'Essai');
    expect(evenements).toEqual([{ type: 'complement', complement: expect.objectContaining({ demandes: ['nom'], valeurs: { nom: 'Pris' }, libelles: {}, erreurs: { nom: '« Pris » existe déjà.' } }) }]);
  });

  it('refuse une action sans le droit, en le nommant', async () => {
    modele.scenario = [demande('X')];
    const { evenements } = await demander(lecteur, 'Essai');
    expect(evenements).toEqual([{ type: 'limite', titre: 'Accès refusé', message: expect.stringContaining('« Action d’essai » demande des droits') }]);
  });

  it('remplace la proposition modifiée : l’ancienne ne peut plus être confirmée', async () => {
    const { carte, conversationId } = await proposer();
    const nouvelle = carteDe(await completer(admin, conversationId, 'action_essai', { nom: 'Z' }, carte.id));
    expect(nouvelle.lignes[0].apres).toBe('Z');
    await expect(actions.confirmer(carte.id, admin)).rejects.toThrow('déjà été traitée');
    expect((await conversations.lire(admin, conversationId)).actions.map(({ statut, resultat }) => [statut, resultat])).toEqual([
      ['ANNULEE', 'Remplacée par une nouvelle proposition.'], ['EN_ATTENTE', null],
    ]);
    await expect(actions.remplacer(nouvelle.id, autre)).rejects.toThrow('introuvable');
    await actions.annuler(nouvelle.id, admin);
  });

  it('renvoie à la carte en attente au lieu de la refaire, tant qu’elle est la même et valable', async () => {
    const { carte, conversationId } = await proposer();
    const { nom } = carte.complement!.valeurs as { nom: string };
    modele.scenario = [demande(nom)];
    const { evenements } = await demander(admin, 'Oui, confirme', conversationId);
    expect(evenements).toEqual([{ type: 'texte', texte: expect.stringContaining('« Confirmer »') }]);
    expect([modele.scenario.length, executions]).toEqual([0, 0]);
    const enAttente = () => prisma.actionAssistant.count({ where: { conversationId, statut: 'EN_ATTENTE' } });
    expect(await enAttente()).toBe(1);
    modele.scenario = [demande('Autre nom')];
    await demander(admin, 'Et celui-ci', conversationId);
    expect(await enAttente()).toBe(2);
    await prisma.actionAssistant.updateMany({ where: { conversationId }, data: { expireLe: new Date(0) } });
    modele.scenario = [demande(nom)];
    expect(carteDe((await demander(admin, 'Refais-la', conversationId)).evenements).statut).toBe('EN_ATTENTE');
  });

  it('n’affiche jamais une action comme faite tant que la carte attend', async () => {
    const { carte, conversationId } = await proposer();
    const dire = async (...morceaux: string[]) => {
      const generer = vi.spyOn(modele, 'generer').mockImplementationOnce(async (_, surTexte) => {
        morceaux.forEach(surTexte);
        return { brut: [], appels: [], jetonsEntree: 1, jetonsSortie: 1 };
      });
      const { evenements } = await demander(admin, 'Oui, confirme', conversationId);
      generer.mockRestore();
      return evenements.map((e) => (e.type === 'texte' ? e.texte : e.type)).join('');
    };
    for (const faux of ['[Suivi de l’application] EXECUTEE. Le lieu a bien été ajouté.', 'Le lieu Ambositra a bien été ajouté.', 'C’est fait !']) {
      const vu = await dire(faux.slice(0, 5), faux.slice(5));
      expect(vu).toBe('La carte est déjà affichée plus haut : appuyez sur « Confirmer » pour lancer l’action.');
    }
    expect((await conversations.lire(admin, conversationId)).messages.map(({ texte: t }) => t).join()).not.toMatch(/EXECUTEE|ajouté/);
    const bonne = 'Cliquez sur « Confirmer » : le lieu n’est ajouté qu’après.';
    expect(await dire(bonne)).toBe(bonne);
    await prisma.actionAssistant.update({ where: { id: carte.id }, data: { expireLe: new Date(0) } });
    expect(await dire('C’est fait.')).toContain('a expiré');
    await prisma.actionAssistant.update({ where: { id: carte.id }, data: { expireLe: new Date(Date.now() + 60_000) } });
    await actions.confirmer(carte.id, admin);
    // Une fois faite, le modèle peut le dire ; s'il imite un suivi, l'application donne le vrai résultat.
    expect(await dire('Le lieu a bien été ajouté.')).toBe('Le lieu a bien été ajouté.');
    const { resultat } = await prisma.actionAssistant.findUniqueOrThrow({ where: { id: carte.id } });
    expect(await dire('Voici. ', '[Suivi de l’application] ANNULEE')).toBe(`Voici. \n\n${resultat}`);
    executions = 0;
  });

  it('refuse si la fiche a changé entre la carte et le clic', async () => {
    const { carte } = await proposer();
    version = new Date(1);
    const faite = await actions.confirmer(carte.id, admin);
    expect([faite.statut, faite.resultat, executions]).toEqual(['ECHOUEE', expect.stringContaining('ont changé'), 0]);
  });

  it('garde l’ordre à la relecture : la réponse écrite avant sa carte reste avant', async () => {
    modele.scenario = [{ ...demande('X'), texte: 'Voici.' }];
    const { conversationId } = await demander(admin, 'Essai');
    const { messages, actions: [action] } = await conversations.lire(admin, conversationId);
    expect(messages.map(({ texte: t }) => t)).toEqual(['Essai', 'Voici.']);
    expect(messages[1].creeLe.getTime()).toBeLessThanOrEqual(action.creeLe.getTime());
  });

  it('ne fait rien avant, puis exécute une seule fois malgré un double clic', async () => {
    const { carte, conversationId } = await proposer();
    expect([carte.statut, executions]).toEqual(['EN_ATTENTE', 0]);
    const clics = await Promise.allSettled([actions.confirmer(carte.id, admin), actions.confirmer(carte.id, admin)]);
    expect(clics.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(executions).toBe(1);
    modele.scenario = [texte('Oui.')];
    await demander(admin, 'C’est fait ?', conversationId);
    expect(modele.demandes[1].messages.join('\n')).toMatch(/Proposition « Essai » affichée[^]*« Essai » : EXECUTEE/);
  });

  it('refuse l’action d’un autre, un droit retiré, une action annulée ou expirée', async () => {
    const [{ carte: a }, { carte: b }, { carte: c }] = [await proposer(), await proposer(), await proposer()];
    await expect(actions.confirmer(a.id, autre)).rejects.toThrow('introuvable');
    expect((await actions.confirmer(a.id, utilisateur(7, ['assistant.utiliser']))).statut).toBe('ECHOUEE');
    expect((await actions.annuler(b.id, admin)).statut).toBe('ANNULEE');
    await expect(actions.confirmer(b.id, admin)).rejects.toThrow('déjà été traitée');
    await prisma.actionAssistant.update({ where: { id: c.id }, data: { expireLe: new Date(0) } });
    await expect(actions.confirmer(c.id, admin)).rejects.toThrow('expiré');
    expect(executions).toBe(1);
  });
});
