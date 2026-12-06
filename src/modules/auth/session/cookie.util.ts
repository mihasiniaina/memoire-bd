import type { CookieOptions, Request, Response } from 'express';
import { env } from '../../../common/settings/env.validator.js';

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

export function optionsCookieSession(): CookieOptions {
  return {
    httpOnly: true,
    secure: env.SESSION_COOKIE_SECURE,
    sameSite: 'lax',
    path: '/',
    maxAge: env.SESSION_ABSOLUTE_TTL_SECONDS * 1000,
  };
}

export function optionsCookieTransaction(): CookieOptions {
  return {
    httpOnly: true,
    secure: env.SESSION_COOKIE_SECURE,
    sameSite: 'lax',
    path: '/auth',
    maxAge: DUREE_TRANSACTION_MS,
  };
}

export function ecrireCookieSession(
  reponse: Response,
  valeur: string,
): void {
  reponse.cookie(env.SESSION_COOKIE_NAME, valeur, optionsCookieSession());
}

export function effacerCookieSession(reponse: Response): void {
  reponse.clearCookie(env.SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure: env.SESSION_COOKIE_SECURE,
    sameSite: 'lax',
    path: '/',
  });
}

export function effacerCookieTransaction(reponse: Response): void {
  reponse.clearCookie(COOKIE_TRANSACTION_CONNEXION, {
    httpOnly: true,
    secure: env.SESSION_COOKIE_SECURE,
    sameSite: 'lax',
    path: '/auth',
  });
}
