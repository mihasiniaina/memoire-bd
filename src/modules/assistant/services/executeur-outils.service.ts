import { BadRequestException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate, type ValidationError } from 'class-validator';
import { messageClient } from '../../../common/errors/message-client.js';
import type { UtilisateurAuthentifie } from '../../auth/auth.types.js';
import { droitsManquants, limiteDroit, nommerManquants } from '../domain/limite.js';
import type { Outil } from '../domain/outil.js';

/** Jeton d'injection de la liste fermée des outils. */
export const OUTILS = Symbol('OUTILS');

/** Retire les `null` du premier niveau : pour le modèle, `null` veut dire « non fourni ». */
const sansNull = (valeur: unknown): object =>
  valeur !== null && typeof valeur === 'object'
    ? Object.fromEntries(Object.entries(valeur).filter(([, v]) => v !== null))
    : {};

/** Messages d'une erreur et de ses champs imbriqués. */
const messages = ({ constraints, children }: ValidationError): string[] => [
  ...Object.values(constraints ?? {}),
  ...(children ?? []).flatMap(messages),
];

async function controler(outil: Outil, bruts: unknown) {
  const instance = plainToInstance(outil.dto as new () => object, sansNull(bruts));
  return { instance, erreurs: await validate(instance, { whitelist: true }) };
}

/** Message de chaque paramètre refusé par les règles de l'API. */
export async function refusParChamp(outil: Outil, bruts: unknown): Promise<Record<string, string>> {
  const { erreurs } = await controler(outil, bruts);
  return Object.fromEntries(erreurs.map((e) => [e.property, messageClient(new BadRequestException(messages(e)))]));
}

/** Choix des outils selon les droits, et validation de leurs arguments. */
@Injectable()
export class ExecuteurOutilsService {
  constructor(@Inject(OUTILS) private readonly outils: readonly Outil[]) {}

  /** Tous les outils, avec les noms des droits qui manquent à cet utilisateur. */
  repartir(utilisateur: UtilisateurAuthentifie): { outil: Outil; manquants: string[] }[] {
    return this.outils.map((outil) => ({ outil, manquants: droitsManquants(outil, utilisateur.permissions) }));
  }

  /** Vrai pour une décision sur laquelle on ne revient pas. */
  estDefinitive(nom: string): boolean {
    return this.outils.some((outil) => outil.nom === nom && outil.genre === 'action' && outil.definitive);
  }

  /**
   * Retrouve un outil en revérifiant les droits : le nom vient du modèle ou de la base.
   *
   * @throws ForbiddenException avec le nom des droits manquants.
   */
  trouver(nom: string, utilisateur: UtilisateurAuthentifie): Outil {
    const trouve = this.repartir(utilisateur).find(({ outil }) => outil.nom === nom);
    if (!trouve) throw new NotFoundException(`Aucun outil ne s’appelle « ${nom} ».`);
    const { outil, manquants } = trouve;
    if (manquants.length > 0) throw new ForbiddenException(limiteDroit(outil, manquants).message);
    return outil;
  }

  /**
   * Mêmes règles que les routes REST : class-transformer puis class-validator.
   * Vérifie ensuite les droits qui dépendent des arguments.
   *
   * @throws BadRequestException si un argument est faux.
   * @throws ForbiddenException avec le nom des droits manquants.
   */
  async valider(outil: Outil, bruts: unknown, utilisateur: UtilisateurAuthentifie): Promise<never> {
    const { instance, erreurs } = await controler(outil, bruts);
    if (erreurs.length > 0) {
      throw new BadRequestException(erreurs.flatMap(messages));
    }
    const arguments_ = instance as never;
    const manquants = nommerManquants(outil.droitsSelon?.(arguments_) ?? [], utilisateur.permissions);
    if (manquants.length > 0) throw new ForbiddenException(limiteDroit(outil, manquants).message);
    return arguments_;
  }
}
