import { Injectable, type MessageEvent } from '@nestjs/common';
import { Observable } from 'rxjs';
import { PrismaService } from '../../infrastructure/prisma/prisma.service.js';
import {
  SELECTION_MESSAGE,
  versMessage,
} from '../notification/notification-relais.service.js';
import {
  DiffuseurService,
  versNotificationPoussee,
  type NotificationPoussee,
} from './diffuseur.service.js';

/** Notifications renvoyées au plus lors d'une reconnexion. */
export const RATTRAPAGE_MAX = 200;
export const INTERVALLE_PING_MS = 25_000;
export const INTERVALLE_VERIFICATION_SESSION_MS = 60_000;
const IDS_MEMORISES = 500;

/** Paramètres d'ouverture d'un flux SSE. */
export interface OuvertureFlux {
  utilisateurId: number;
  sessionId: string;
  /** En-tête `Last-Event-ID` envoyé par EventSource à la reconnexion. */
  dernierId?: string;
}

/**
 * Construit le flux SSE d'un utilisateur :
 * 1. abonnement au diffuseur d'abord, pour ne rien manquer pendant le rattrapage ;
 * 2. rattrapage depuis `Last-Event-ID` (notifications créées pendant la coupure) ;
 * 3. puis le direct, dédoublonné par id (le broker livre « au moins une fois ») ;
 * 4. un ping régulier garde la connexion ouverte à travers les proxys ;
 * 5. le flux se ferme quand la session est révoquée ou expirée.
 */
@Injectable()
export class FluxNotificationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly diffuseur: DiffuseurService,
  ) {}

  /**
   * Ouvre le flux SSE de l'utilisateur ; le désabonnement est fait à la fermeture.
   *
   * @param ouverture - Utilisateur, session à surveiller et dernier identifiant reçu.
   */
  ouvrir({ utilisateurId, sessionId, dernierId }: OuvertureFlux): Observable<MessageEvent> {
    return new Observable<MessageEvent>((abonne) => {
      const envoyes = new Set<string>();
      const emettre = (n: NotificationPoussee) => {
        if (envoyes.has(n.id)) return;
        envoyes.add(n.id);
        if (envoyes.size > IDS_MEMORISES) {
          envoyes.delete(envoyes.values().next().value as string);
        }
        abonne.next({ id: n.id, type: 'notification', data: n });
      };

      const sujet = this.diffuseur.abonner(utilisateurId);
      const enAttente: NotificationPoussee[] = [];
      let enDirect = false;
      sujet.subscribe((n) => (enDirect ? emettre(n) : enAttente.push(n)));

      void (async () => {
        if (dernierId !== undefined && /^\d{1,19}$/.test(dernierId)) {
          for (const n of await this.rattrapage(utilisateurId, BigInt(dernierId))) emettre(n);
        }
        enDirect = true;
        enAttente.splice(0).forEach(emettre);
      })().catch((erreur: unknown) => abonne.error(erreur));

      const ping = setInterval(
        () => abonne.next({ type: 'ping', data: '' }),
        INTERVALLE_PING_MS,
      );
      const verification = setInterval(() => {
        void this.sessionValide(sessionId).then(
          (valide) => valide || abonne.complete(),
          () => undefined,
        );
      }, INTERVALLE_VERIFICATION_SESSION_MS);

      return () => {
        clearInterval(ping);
        clearInterval(verification);
        this.diffuseur.desabonner(utilisateurId, sujet);
      };
    });
  }

  /** Notifications de l'utilisateur postérieures à `apres`, dans l'ordre. */
  async rattrapage(utilisateurId: number, apres: bigint): Promise<NotificationPoussee[]> {
    const lignes = await this.prisma.notification.findMany({
      where: { id: { gt: apres }, destinataires: { some: { utilisateurId } } },
      select: SELECTION_MESSAGE,
      orderBy: { id: 'asc' },
      take: RATTRAPAGE_MAX,
    });
    return lignes.map((l) => versNotificationPoussee(versMessage(l)));
  }

  /**
   * Lecture seule : ne prolonge pas la session, sinon un onglet ouvert
   * suffirait à neutraliser l'expiration pour inactivité.
   */
  async sessionValide(sessionId: string): Promise<boolean> {
    const session = await this.prisma.session.findUnique({
      where: { id: sessionId },
      select: { revoqueeLe: true, expirationAbsolue: true, inactiviteExpireLe: true },
    });
    const maintenant = Date.now();
    return (
      session !== null &&
      session.revoqueeLe === null &&
      session.expirationAbsolue.getTime() > maintenant &&
      session.inactiviteExpireLe.getTime() > maintenant
    );
  }
}
