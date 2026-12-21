import { Injectable } from '@nestjs/common';
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import { env } from '../../../common/settings/env.validator.js';

const ALGORITHME = 'aes-256-gcm';
const LONGUEUR_IV = 12;

/** Primitives cryptographiques des sessions : chiffrement AES-256-GCM, hachage, jetons aléatoires. */
@Injectable()
export class TokenCipherService {
  private readonly cle = Buffer.from(env.SESSION_ENCRYPTION_KEY, 'base64url');

  /** Chiffre une valeur avec AES-256-GCM et un IV aléatoire. */
  chiffrer(valeur: string): string {
    const iv = randomBytes(LONGUEUR_IV);
    const chiffreur = createCipheriv(ALGORITHME, this.cle, iv);
    const contenu = Buffer.concat([
      chiffreur.update(valeur, 'utf8'),
      chiffreur.final(),
    ]);
    const tag = chiffreur.getAuthTag();
    return [iv, tag, contenu]
      .map((partie) => partie.toString('base64url'))
      .join('.');
  }

  /** Déchiffre une valeur produite par `chiffrer`. */
  dechiffrer(valeur: string): string {
    const parties = valeur.split('.');
    if (parties.length !== 3) {
      throw new Error('Valeur chiffrée invalide.');
    }
    const iv = Buffer.from(parties[0], 'base64url');
    const tag = Buffer.from(parties[1], 'base64url');
    const contenu = Buffer.from(parties[2], 'base64url');
    if (iv.length !== LONGUEUR_IV || tag.length !== 16) {
      throw new Error('Valeur chiffrée invalide.');
    }
    const dechiffreur = createDecipheriv(ALGORITHME, this.cle, iv);
    dechiffreur.setAuthTag(tag);
    return Buffer.concat([
      dechiffreur.update(contenu),
      dechiffreur.final(),
    ]).toString('utf8');
  }

  /** Calcule l'empreinte SHA-256 utilisée pour stocker les identifiants de session. */
  hacher(valeur: string): string {
    return createHash('sha256').update(valeur, 'utf8').digest('hex');
  }

  /** Génère un jeton opaque aléatoire encodé en base64url. */
  genererJeton(octets = 32): string {
    return randomBytes(octets).toString('base64url');
  }

  /** Compare deux jetons en temps constant. */
  comparer(a: string, b: string): boolean {
    const premier = Buffer.from(a, 'utf8');
    const second = Buffer.from(b, 'utf8');
    if (premier.length !== second.length) return false;
    return timingSafeEqual(premier, second);
  }
}
