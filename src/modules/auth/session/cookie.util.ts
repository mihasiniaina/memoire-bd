import type { CookieOptions, Request, Response } from 'express';
import { env } from '../../../common/settings/env.validator.js';

/** Nom du cookie qui porte la transaction OIDC chiffrée pendant la connexion. */
export const COOKIE_TRANSACTION_CONNEXION = 'cem_connexion';
const DUREE_TRANSACTION_MS = 10 * 60 * 1000;

/** Lit un cookie sans dépendance externe. */
export function lireCookie(
  requete: Request,
  nom: string,
): string | undefined {
  const entete = requete.headers.cookie;
  if (entete === undefined) return undefined;

  for (const morceau of entete.split(';')) {
    const separateur = morceau.indexOf('=');
    if (separateur === -1) continue;
    const cle = morceau.slice(0, separateur).trim();
    if (cle !== nom) continue;
    const valeur = morceau.slice(separateur + 1).trim();
    try {
      return decodeURIComponent(valeur);
    } catch {
      return valeur;
    }
  }
  return undefined;
}

/** Options du cookie de session : httpOnly, SameSite=Lax, durée de vie absolue de la session. */
export function optionsCookieSession(): CookieOptions {
  return {
    httpOnly: true,
    secure: env.SESSION_COOKIE_SECURE,
    sameSite: 'lax',
    path: '/',
    maxAge: env.SESSION_ABSOLUTE_TTL_SECONDS * 1000,
  };
}

/** Options du cookie de transaction : limité à `/auth` et valable 10 minutes. */
export function optionsCookieTransaction(): CookieOptions {
  return {
    httpOnly: true,
    secure: env.SESSION_COOKIE_SECURE,
    sameSite: 'lax',
    path: '/auth',
    maxAge: DUREE_TRANSACTION_MS,
  };
}

/** Pose le cookie de session opaque sur la réponse. */
export function ecrireCookieSession(
  reponse: Response,
  valeur: string,
): void {
  reponse.cookie(env.SESSION_COOKIE_NAME, valeur, optionsCookieSession());
}

/** Efface le cookie de session. */
export function effacerCookieSession(reponse: Response): void {
  reponse.clearCookie(env.SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure: env.SESSION_COOKIE_SECURE,
    sameSite: 'lax',
    path: '/',
  });
}

/** Efface le cookie de transaction de connexion. */
export function effacerCookieTransaction(reponse: Response): void {
  reponse.clearCookie(COOKIE_TRANSACTION_CONNEXION, {
    httpOnly: true,
    secure: env.SESSION_COOKIE_SECURE,
    sameSite: 'lax',
    path: '/auth',
  });
}
