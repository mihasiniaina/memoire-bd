import { ConflictException, NotFoundException } from '@nestjs/common';
import { IsInt, IsOptional, IsString, MaxLength } from 'class-validator';
import { DatabaseUnavailableError, UnknownDatabaseError } from '../../../common/errors/database.errors.js';
import { messageClient } from '../../../common/errors/message-client.js';
import type { UtilisateurAuthentifie } from '../../auth/auth.types.js';
import { PERMISSIONS } from '../../securite/permissions/permission-codes.js';
import { limiteChamp, limiteFonction } from '../domain/limite.js';
import { action, consultation, entier, facultatif, schema, texte, type OutilAction } from '../domain/outil.js';
import { lirePrecisions, texteDesPrecisions } from '../domain/precision.js';
import { ExecuteurOutilsService } from './executeur-outils.service.js';

class DecisionArgs {
  @IsInt()
  id: number;

  @IsOptional()
  @IsString()
  @MaxLength(10)
  motif?: string;
}
class SuppressionArgs {
  @IsString()
  ressource: string;
}

const lire = vi.fn(async () => 'lu');
const preparer = vi.fn(async () => ({ titre: 'Carte', lignes: [] }));
const executer = vi.fn(async () => 'fait');

/** Outils factices : seuls leurs droits et leurs arguments comptent ici. */
const journal = consultation<DecisionArgs>({
  nom: 'lire_journal', titre: 'Lire le journal', description: '', parametres: schema({}), champs: [], dto: DecisionArgs,
  permissions: [PERMISSIONS.journal.lire], executer: lire,
});
const valider = action<DecisionArgs>({
  nom: 'valider_attestation', titre: 'Valider une attestation', description: '',
  parametres: schema({ id: entier('Numéro.'), motif: facultatif(texte('Motif.')) }), dto: DecisionArgs,
  permissions: [PERMISSIONS.attestations.approuver], consulte: [PERMISSIONS.attestations.lire],
  libelleJournal: 'Validation', preparer, executer,
});
const supprimer = action<SuppressionArgs>({
  nom: 'demander_suppression', titre: 'Demander une suppression', description: '', parametres: schema({}), dto: SuppressionArgs,
  permissions: [PERMISSIONS.suppression.creer], consulte: [],
  droitsSelon: ({ ressource }) => [ressource === 'lieu' ? PERMISSIONS.lieux.supprimer : PERMISSIONS.agents.supprimer],
  libelleJournal: 'Suppression', preparer, executer,
});

const executeur = new ExecuteurOutilsService([journal, valider, supprimer]);
const avec = (...permissions: string[]): UtilisateurAuthentifie => ({
  id: 7, keycloakId: null, email: null, nom: 'U', actif: true, roles: [], groupes: [], permissions,
});
const { approuver, lire: consulter } = PERMISSIONS.attestations;
const permis = (utilisateur: UtilisateurAuthentifie) =>
  executeur.repartir(utilisateur).filter(({ manquants }) => manquants.length === 0).map(({ outil }) => outil.nom);

describe('Contrat d’un outil', () => {
  it('interdit à la compilation une action sans préparation ou sans droits de consultation', () => {
    const base = { nom: 'x', titre: 'X', description: '', parametres: schema({}), dto: DecisionArgs, permissions: [], libelleJournal: 'X', executer };
    // @ts-expect-error `preparer` manque.
    const sansPreparer: Omit<OutilAction<DecisionArgs>, 'genre'> = { ...base, consulte: [] };
    // @ts-expect-error `consulte` manque.
    const sansConsulte: Omit<OutilAction<DecisionArgs>, 'genre'> = { ...base, preparer };
    expect([sansPreparer, sansConsulte]).toHaveLength(2);
  });

  it('exige toutes les propriétés et marque les facultatives', () => {
    expect(valider.parametres).toEqual({
      type: 'object', additionalProperties: false, required: ['id', 'motif'],
      properties: {
        id: { type: 'integer', description: 'Numéro.' },
        motif: { type: ['string', 'null'], description: 'Motif. null si inconnu.' },
      },
    });
  });
});

describe('Droits', () => {
  it('ne garde que les outils permis', () => {
    expect(permis(avec())).toEqual([]);
    expect(permis(avec(PERMISSIONS.journal.lire))).toEqual(['lire_journal']);
    expect(permis(avec(approuver, consulter))).toEqual(['valider_attestation']);
  });

  it('refuse d’approuver sans consulter, et de consulter sans approuver', () => {
    expect(permis(avec(approuver))).toEqual([]);
    expect(permis(avec(consulter))).toEqual([]);
    expect(() => executeur.trouver('valider_attestation', avec(approuver))).toThrow(
      '« Valider une attestation » demande un droit que vous n’avez pas : « Consulter les prises en charge (attestations) ». Demandez-le à un administrateur.',
    );
    expect(() => executeur.trouver('valider_attestation', avec())).toThrow(
      '« Valider une attestation » demande des droits que vous n’avez pas : « Approuver une prise en charge », « Consulter les prises en charge (attestations) ». Demandez-les à un administrateur.',
    );
  });

  it('revérifie le droit à chaque appel', () => {
    const utilisateur = avec(approuver, consulter);
    expect(executeur.trouver('valider_attestation', utilisateur)).toBe(valider);
    utilisateur.permissions = [consulter];
    expect(() => executeur.trouver('valider_attestation', utilisateur)).toThrow('un droit que vous n’avez pas');
  });

  it('ne connaît que la liste fermée', () => {
    for (const nom of ['tout_supprimer', '', 'constructor', '__proto__']) {
      expect(() => executeur.trouver(nom, avec(approuver, consulter))).toThrow(NotFoundException);
    }
  });

  it('exige le droit qui dépend du type d’élément', async () => {
    const utilisateur = avec(PERMISSIONS.suppression.creer, PERMISSIONS.lieux.supprimer);
    await expect(executeur.valider(supprimer, { ressource: 'lieu' }, utilisateur)).resolves.toEqual({ ressource: 'lieu' });
    await expect(executeur.valider(supprimer, { ressource: 'agent' }, utilisateur)).rejects.toThrow(
      '« Demander une suppression » demande un droit que vous n’avez pas : « Supprimer les agents »',
    );
  });

  it('n’appelle jamais un outil pendant le contrôle', () => {
    for (const fonction of [lire, preparer, executer]) expect(fonction).not.toHaveBeenCalled();
  });
});

describe('Arguments du modèle', () => {
  const utilisateur = avec(approuver, consulter);
  const erreur = async (bruts: unknown) => messageClient(await executeur.valider(valider, bruts, utilisateur).catch((e: unknown) => e));

  it('accepte une valeur juste, ignore les champs en trop et les valeurs null', async () => {
    const lus: unknown = await executeur.valider(valider, { id: 12, motif: null, statut: 'VALIDEE', utilisateurId: 1 }, utilisateur);
    expect(lus).toEqual({ id: 12 });
    expect(lus).toBeInstanceOf(DecisionArgs);
  });

  it('refuse en français un champ absent, du mauvais type ou trop long', async () => {
    expect(await erreur({})).toBe('Le champ « id » doit être un nombre entier.');
    expect(await erreur({ id: '12' })).toBe('Le champ « id » doit être un nombre entier.');
    expect(await erreur({ id: 1, motif: 'beaucoup trop long' })).toBe('Le champ « motif » ne doit pas dépasser 10 caractères.');
  });

  it('refuse ce qui n’est pas un objet', async () => {
    for (const bruts of [null, undefined, 'id=12', 12, [], [{ id: 12 }]]) {
      expect(await erreur(bruts)).toBe('Le champ « id » doit être un nombre entier.');
    }
  });
});

describe('Messages de refus', () => {
  it('dit qu’une fonction n’existe pas', () => {
    expect(limiteFonction('envoyer un e-mail')).toEqual({
      titre: 'Fonction non disponible',
      message: 'L’assistant n’a pas de fonction pour : envoyer un e-mail. Rien n’a été fait. Utilisez la page correspondante de l’application.',
    });
  });

  it('dit qu’une demande est hors du champ, avec ce qui est possible', () => {
    const { titre, message } = limiteChamp('donner une recette', ['lire le journal']);
    expect(titre).toBe('Hors de mon champ d’action');
    expect(message).toBe(
      'Je réponds seulement sur la gestion des frais médicaux de la CEM dans cette application. Je ne peux donc pas traiter : donner une recette. Rien n’a été fait. Vous pouvez par exemple me demander de : lire le journal.',
    );
    expect(limiteChamp('x', []).message).toMatch(/Rien n’a été fait\.$/);
  });

  it('borne le résumé écrit par le modèle', () => {
    expect(limiteFonction(`a\n\n${'b'.repeat(500)}`).message).toContain(`pour : a ${'b'.repeat(147)}…. Rien`);
    expect(limiteFonction('  ').message).toContain('pour : cette demande.');
  });

  it('ne montre aucun détail technique', () => {
    expect(messageClient(new UnknownDatabaseError(new Error('colonne secrete')))).toBe('Une erreur interne est survenue.');
    expect(messageClient(new Error('mot de passe de la base'))).toBe('Une erreur interne est survenue.');
    expect(messageClient('texte')).toBe('Une erreur interne est survenue.');
    expect(messageClient(new DatabaseUnavailableError())).toBe('La base de données est indisponible. Réessayez dans un instant.');
    expect(messageClient(new ConflictException('Déjà validée.'))).toBe('Déjà validée.');
  });
});

describe('Questions de précision', () => {
  const question = (choix: unknown, libelle: unknown = 'Sur quelle période ?') => ({ questions: [{ question: libelle, choix }] });

  it('retire les doublons et les espaces, et garde cinq réponses', () => {
    expect(lirePrecisions(question([' Novembre ', 'Novembre', 'Décembre', '', 3]))).toEqual([
      { question: 'Sur quelle période ?', choix: ['Novembre', 'Décembre'] },
    ]);
    expect(lirePrecisions(question(['1', '2', '3', '4', '5', '6']))![0].choix).toHaveLength(5);
  });

  it('coupe les textes trop longs', () => {
    const [lue] = lirePrecisions(question(['a'.repeat(300), 'b'], 'q'.repeat(300)))!;
    expect([lue.question.length, lue.choix[0].length]).toEqual([200, 80]);
  });

  it('rejette une forme incorrecte', () => {
    const une = { question: 'Q ?', choix: ['a', 'b'] };
    for (const bruts of [null, {}, { questions: [] }, { questions: 'Q ?' }, { questions: [null] }, { questions: [une, une, une, une] },
      question(['une seule']), question('a, b'), question(['a', 'b'], ' ')]) {
      expect(lirePrecisions(bruts)).toBeNull();
    }
  });

  it('donne un texte relisible dans la conversation', () => {
    expect(texteDesPrecisions([{ question: 'Quand ?', choix: ['Hier', 'Demain'] }])).toBe('Quand ?\n- Hier\n- Demain');
  });
});
