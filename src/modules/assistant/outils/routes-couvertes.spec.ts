import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants.js';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { ACTION_METIER_METADATA } from '../../../infrastructure/journalisation/action-metier.decorator.js';
import { PERMISSIONS_METADATA } from '../../securite/authorization/require-permissions.decorator.js';
import type { Outil, OutilAction } from '../domain/outil.js';
import { OutilsAttestations } from './attestations.outils.js';
import { OutilsPrestataires } from './prestataires.outils.js';
import { OutilsReferentiels } from './referentiels.outils.js';

/**
 * L'assistant fait tout ce que l'application permet, sauf ce qui est exclu ici avec sa raison.
 * Une route d'écriture nouvelle fait échouer ce test tant qu'elle n'est pas classée.
 */
const EXCLUES: [RegExp, string][] = [
  [/ \/(roles|groupes|invitations|utilisateurs)(\/|$)/, 'rôles et comptes : dans leur page, pour plus de sécurité (D11, D13)'],
  [/ \/deletion-requests(\/|$)/, 'suppressions : dans les pages (D12)'],
  [/ \/auth\//, 'connexion : jamais par le modèle'],
  [/ \/assistant\//, 'l’assistant lui-même'],
  [/ \/notifications\//, 'marquer comme lu : se fait en ouvrant le panneau'],
];
const A_VENIR: [RegExp, string][] = [
  [/ \/(agents|agent-families)(\/|$)/, '6d'],
];

interface Route {
  cle: string;
  droits: string[];
  journal?: string;
}

const MODULES = join(process.cwd(), 'src', 'modules');
const routes: Route[] = [];
const absent = null as never;
const outils = [OutilsReferentiels, OutilsAttestations, OutilsPrestataires].flatMap(
  (Classe) => new (Classe as unknown as new (...a: never[]) => { outils: readonly Outil[] })(...Array<never>(21).fill(absent)).outils,
);
const actions = outils.filter((outil): outil is OutilAction<never> => outil.genre === 'action');

beforeAll(async () => {
  const fichiers = readdirSync(MODULES, { recursive: true, encoding: 'utf8' }).filter((nom) => nom.endsWith('.controller.ts'));
  for (const fichier of fichiers) {
    const exporte = (await import(join(MODULES, fichier))) as Record<string, new () => object>;
    for (const classe of Object.values(exporte)) {
      const base = Reflect.getMetadata(PATH_METADATA, classe) as string | undefined;
      if (base === undefined) continue;
      const deLaClasse = (Reflect.getMetadata(PERMISSIONS_METADATA, classe) as string[] | undefined) ?? [];
      for (const nom of Object.getOwnPropertyNames(classe.prototype)) {
        const fonction = (classe.prototype as Record<string, object>)[nom];
        const methode = Reflect.getMetadata(METHOD_METADATA, fonction) as RequestMethod | undefined;
        if (methode === undefined || methode === RequestMethod.GET) continue;
        const chemin = [base, Reflect.getMetadata(PATH_METADATA, fonction) as string].filter((partie) => partie && partie !== '/').join('/');
        routes.push({
          cle: `${RequestMethod[methode]} /${chemin}`,
          droits: (Reflect.getMetadata(PERMISSIONS_METADATA, fonction) as string[] | undefined) ?? deLaClasse,
          journal: Reflect.getMetadata(ACTION_METIER_METADATA, fonction) as string | undefined,
        });
      }
    }
  }
}, 60_000);

it('classe chaque route d’écriture : faite, à venir ou exclue', () => {
  expect(routes.length).toBeGreaterThan(50);
  const faites = new Set(actions.map(({ route }) => route));
  const classement = routes.map(({ cle }) => [cle, [faites.has(cle), ...[...EXCLUES, ...A_VENIR].map(([motif]) => motif.test(cle))].filter(Boolean).length]);
  expect(classement.filter(([, fois]) => fois !== 1)).toEqual([]);
});

it('reprend les droits et le libellé de journal de la route', () => {
  expect(actions).toHaveLength(24);
  for (const { nom, route, permissions, libelleJournal } of actions) {
    const reelle = routes.find(({ cle }) => cle === route);
    expect([nom, reelle?.droits, reelle?.journal]).toEqual([nom, permissions, libelleJournal]);
  }
});
