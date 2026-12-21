import { Injectable } from '@nestjs/common';
import { Subject } from 'rxjs';
import type { MessageNotification } from '../notification/notification-relais.service.js';

/** Notification telle que poussée au navigateur : sans la liste des destinataires. */
export type NotificationPoussee = Omit<MessageNotification, 'destinataires'>;

/** Retire la liste des destinataires avant d'envoyer la notification au navigateur. */
export function versNotificationPoussee({
  destinataires: _destinataires,
  ...notification
}: MessageNotification): NotificationPoussee {
  return notification;
}

/**
 * Registre en mémoire des flux ouverts sur cette instance : chaque
 * utilisateur peut avoir plusieurs onglets. Un message reçu du broker n'est
 * poussé qu'aux flux de ses destinataires connectés ici.
 */
@Injectable()
export class DiffuseurService {
  private readonly flux = new Map<number, Set<Subject<NotificationPoussee>>>();

  /** Ouvre un flux pour l'utilisateur (un par onglet). */
  abonner(utilisateurId: number): Subject<NotificationPoussee> {
    const sujet = new Subject<NotificationPoussee>();
    let ensemble = this.flux.get(utilisateurId);
    if (ensemble === undefined) {
      ensemble = new Set();
      this.flux.set(utilisateurId, ensemble);
    }
    ensemble.add(sujet);
    return sujet;
  }

  /** Ferme le flux et retire l'utilisateur du registre s'il n'a plus d'onglet ouvert. */
  desabonner(utilisateurId: number, sujet: Subject<NotificationPoussee>): void {
    const ensemble = this.flux.get(utilisateurId);
    if (ensemble === undefined) return;
    ensemble.delete(sujet);
    sujet.complete();
    if (ensemble.size === 0) this.flux.delete(utilisateurId);
  }

  /** Pousse le message aux destinataires connectés ; renvoie le nombre de flux atteints. */
  pousser(message: MessageNotification): number {
    const notification = versNotificationPoussee(message);
    let atteints = 0;
    for (const id of message.destinataires) {
      for (const sujet of this.flux.get(id) ?? []) {
        sujet.next(notification);
        atteints++;
      }
    }
    return atteints;
  }

  get connexions(): number {
    let total = 0;
    for (const ensemble of this.flux.values()) total += ensemble.size;
    return total;
  }
}
