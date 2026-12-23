import { HttpStatus } from '@nestjs/common';
import { traduireCorps, traduireMessage } from './messages-fr.js';
import {
  CheckConstraintError,
  ForeignKeyError,
  RecordNotFoundError,
  UniqueConstraintError,
} from './database.errors.js';
import { translatePrismaError } from './prisma-error.translator.js';
import { Prisma } from '../../generated/prisma/client.js';
import { ApplicationExceptionFilter } from '../filters/application-exception.filter.js';
import { messageImageRefusee } from '../pipes/image-file.pipe.js';

describe('traduireMessage (D18)', () => {
  it.each([
    ['nom should not be empty', 'Le champ « nom » est obligatoire.'],
    ['matricule must not be less than 1', 'Le champ « matricule » doit être supérieur ou égal à 1.'],
    ['nom must be shorter than or equal to 100 characters', 'Le champ « nom » ne doit pas dépasser 100 caractères.'],
    ['statut must be one of the following values: a, b', 'Le champ « statut » doit valoir l’une des valeurs suivantes : a, b.'],
    ['each value in roles must be an integer number', 'Chaque valeur du champ « roles » doit être un nombre entier.'],
    ['Validation failed (numeric string is expected)', 'Un nombre entier est attendu.'],
    ['File too large', 'Fichier trop volumineux.'],
  ])('%s', (anglais, francais) => {
    expect(traduireMessage(anglais)).toBe(francais);
  });

  it('laisse nos messages français intacts', () => {
    expect(traduireMessage('Le lieu « X » existe déjà.')).toBe('Le lieu « X » existe déjà.');
  });

  it('n’affiche qu’une fois un message répété (U7)', () => {
    expect(
      traduireCorps({ message: ['Le nom ne peut pas être vide.', 'Le nom ne peut pas être vide.'] }),
    ).toEqual({ message: ['Le nom ne peut pas être vide.'] });
  });

  it('traduit chaque élément d’une liste de messages', () => {
    expect(traduireCorps({ statusCode: 400, message: ['nom should not be empty'] })).toEqual({
      statusCode: 400,
      message: ['Le champ « nom » est obligatoire.'],
    });
  });
});

describe('erreurs de base en français', () => {
  it('introuvable et doublon', () => {
    expect(new RecordNotFoundError('Location').message).toBe('Le lieu est introuvable.');
    expect(new UniqueConstraintError('Agent', ['matricule']).message).toBe('L’agent existe déjà.');
  });

  const fk = (message: string) =>
    new Prisma.PrismaClientKnownRequestError('fk', {
      code: 'P2003',
      clientVersion: 'test',
      meta: {
        driverAdapterError: {
          cause: {
            originalCode: '23503',
            originalMessage: message,
            kind: 'ForeignKeyConstraintViolation',
            constraint: { index: 'agents_structure_orga_id_fkey' },
          },
        },
      },
    });

  it('référence absente (A5) : message précis, statut 422', () => {
    const erreur = translatePrismaError(
      fk('insert or update on table "agents" violates foreign key constraint "agents_structure_orga_id_fkey"'),
      'Agent',
    ) as ForeignKeyError;
    expect(erreur.cas).toBe('reference');
    expect(erreur.message).toBe('La structure (agence ou service) indiqué(e) n’existe pas.');
    expect(statut(erreur)).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
  });

  it('ligne encore utilisée : statut 409', () => {
    const erreur = translatePrismaError(
      fk('update or delete on table "agences" violates foreign key constraint "agents_structure_orga_id_fkey" on table "agents"'),
      'Agence',
    ) as ForeignKeyError;
    expect(erreur.cas).toBe('utilise');
    expect(erreur.message).toBe('L’agence est encore utilisé(e) par d’autres données.');
    expect(statut(erreur)).toBe(HttpStatus.CONFLICT);
  });

  it('règle de cohérence (PR2) : statut 400 avec le message de la contrainte', () => {
    const erreur = new CheckConstraintError('Provider', 'chk_prestataire_convention', 'La date de fin…');
    expect(statut(erreur)).toBe(HttpStatus.BAD_REQUEST);
  });
});

describe('messageImageRefusee (F3)', () => {
  it('format refusé, sans exposer l’expression régulière', () => {
    expect(
      messageImageRefusee(
        'Validation failed (current file type is image/png, expected type is /^(image\\/jpeg|image\\/png|image\\/webp)$/)',
      ),
    ).toBe('Format non accepté : JPEG, PNG ou WEBP.');
  });

  it('taille dépassée', () => {
    expect(messageImageRefusee('Validation failed (current file size is 9, expected size is less than 2)')).toMatch(
      /^Image trop volumineuse : .* Mo maximum\.$/,
    );
  });
});

function statut(exception: unknown): number {
  return (new ApplicationExceptionFilter() as unknown as { getStatus(e: unknown): number }).getStatus(exception);
}
