import { Injectable, Logger } from '@nestjs/common';
import { env } from '../../../common/settings/env.validator.js';

export interface KeycloakUtilisateur {
  id: string;
  username: string;
  email?: string;
  firstName?: string;
  lastName?: string;
  enabled: boolean;
  emailVerified: boolean;
}

export class KeycloakAdminError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly details?: string,
  ) {
    super(message);
    this.name = 'KeycloakAdminError';
  }
}

interface JetonAdmin {
  valeur: string;
  expireLe: number;
}

export interface CreationUtilisateurKeycloak {
  email: string;
  nom: string;
  motDePasse?: string;
  emailVerifie?: boolean;
}

@Injectable()
export class KeycloakAdminService {
  private readonly logger = new Logger(KeycloakAdminService.name);
  private jeton?: JetonAdmin;

  private get baseUrl(): string {
    return `${env.KEYCLOAK_URL.replace(/\/+$/, '')}/admin/realms/${env.KEYCLOAK_REALM}`;
  }

  /** Obtient un jeton de service compte avec mise en cache. */
  private async obtenirJeton(): Promise<string> {
    const maintenant = Date.now();
    if (this.jeton !== undefined && this.jeton.expireLe > maintenant) {
      return this.jeton.valeur;
    }

    const identifiants = Buffer.from(
      `${env.KEYCLOAK_ADMIN_CLIENT_ID}:${env.KEYCLOAK_ADMIN_CLIENT_SECRET}`,
      'utf8',
    ).toString('base64');
    const reponse = await fetch(
      `${env.KEYCLOAK_URL.replace(/\/+$/, '')}/realms/${env.KEYCLOAK_REALM}/protocol/openid-connect/token`,
      {
        method: 'POST',
        headers: {
          Authorization: `Basic ${identifiants}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({ grant_type: 'client_credentials' }),
        signal: AbortSignal.timeout(env.KEYCLOAK_TIMEOUT_MS),
      },
    );

    if (!reponse.ok) {
      const details = await reponse.text();
      this.logger.error(
        `Jeton administrateur Keycloak refusé (${reponse.status}): ${details}`,
      );
      throw new KeycloakAdminError(
        'Impossible d’obtenir un jeton administrateur Keycloak.',
        reponse.status,
        details,
      );
    }

    const corps = (await reponse.json()) as {
      access_token?: unknown;
      expires_in?: unknown;
    };
    if (typeof corps.access_token !== 'string') {
      throw new KeycloakAdminError(
        'Réponse de jeton Keycloak invalide.',
        reponse.status,
      );
    }
    const duree =
      typeof corps.expires_in === 'number' ? corps.expires_in : 60;
    this.jeton = {
      valeur: corps.access_token,
      expireLe: maintenant + Math.max(duree - 30, 10) * 1000,
    };
    return this.jeton.valeur;
  }

  /** Exécute une requête Admin REST avec renouvellement du jeton sur 401. */
  private async requete<T>(
    chemin: string,
    init: RequestInit = {},
    reessayer = true,
  ): Promise<T> {
    const jeton = await this.obtenirJeton();
    const entetes = new Headers(init.headers);
    entetes.set('Authorization', `Bearer ${jeton}`);
    if (init.body !== undefined) {
      entetes.set('Content-Type', 'application/json');
    }

    const reponse = await fetch(`${this.baseUrl}${chemin}`, {
      ...init,
      headers: entetes,
      signal: AbortSignal.timeout(env.KEYCLOAK_TIMEOUT_MS),
    });

    if (reponse.status === 401 && reessayer) {
      this.jeton = undefined;
      return this.requete<T>(chemin, init, false);
    }
    if (!reponse.ok) {
      const details = await reponse.text();
      this.logger.error(
        `Keycloak Admin ${init.method ?? 'GET'} ${chemin} a échoué (${reponse.status}): ${details}`,
      );
      throw new KeycloakAdminError(
        `Opération Keycloak Admin refusée (${reponse.status}).`,
        reponse.status,
        details,
      );
    }
    if (reponse.status === 204) return undefined as T;
    const texte = await reponse.text();
    return (texte.length === 0 ? undefined : JSON.parse(texte)) as T;
  }

  async rechercherParEmail(
    email: string,
  ): Promise<KeycloakUtilisateur | null> {
    const normalise = email.trim().toLowerCase();
    const utilisateurs = await this.requete<KeycloakUtilisateur[]>(
      `/users?email=${encodeURIComponent(normalise)}&exact=true&max=20`,
    );
    return (
      utilisateurs.find(
        (utilisateur) =>
          utilisateur.email?.trim().toLowerCase() === normalise,
      ) ?? null
    );
  }

  async obtenirParId(id: string): Promise<KeycloakUtilisateur | null> {
    try {
      return await this.requete<KeycloakUtilisateur>(
        `/users/${encodeURIComponent(id)}`,
      );
    } catch (erreur: unknown) {
      if (erreur instanceof KeycloakAdminError && erreur.status === 404) {
        return null;
      }
      throw erreur;
    }
  }

  /**
   * Crée l'identité Keycloak. Un utilisateur déjà présent avec la même adresse
   * e-mail est réutilisé afin de rendre l'invitation idempotente.
   */
  async creerUtilisateur(
    donnees: CreationUtilisateurKeycloak,
  ): Promise<{ utilisateur: KeycloakUtilisateur; cree: boolean }> {
    const email = donnees.email.trim().toLowerCase();
    const existant = await this.rechercherParEmail(email);
    if (existant !== null) return { utilisateur: existant, cree: false };

    const corps: Record<string, unknown> = {
      username: email,
      email,
      firstName: donnees.nom,
      lastName: '',
      enabled: true,
      emailVerified: donnees.emailVerifie ?? false,
    };
    if (donnees.motDePasse !== undefined) {
      corps.credentials = [
        {
          type: 'password',
          value: donnees.motDePasse,
          temporary: false,
        },
      ];
    }

    try {
      await this.requete<void>('/users', {
        method: 'POST',
        body: JSON.stringify(corps),
      });
    } catch (erreur: unknown) {
      if (erreur instanceof KeycloakAdminError && erreur.status === 409) {
        const concurrent = await this.rechercherParEmail(email);
        if (concurrent !== null) {
          return { utilisateur: concurrent, cree: false };
        }
      }
      throw erreur;
    }

    const cree = await this.rechercherParEmail(email);
    if (cree === null) {
      throw new KeycloakAdminError(
        'Keycloak a créé l’utilisateur mais celui-ci est introuvable.',
        502,
      );
    }
    return { utilisateur: cree, cree: true };
  }

  async envoyerEmailActions(
    utilisateurId: string,
    actions: readonly string[],
    clientId: string,
    redirectUri: string,
    dureeSecondes: number,
  ): Promise<void> {
    const parametres = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      lifespan: String(dureeSecondes),
    });
    await this.requete<void>(
      `/users/${encodeURIComponent(utilisateurId)}/execute-actions-email?${parametres.toString()}`,
      {
        method: 'PUT',
        body: JSON.stringify(actions),
      },
    );
  }

  async mettreAJourUtilisateur(
    utilisateurId: string,
    donnees: Partial<
      Pick<
        KeycloakUtilisateur,
        'email' | 'firstName' | 'lastName' | 'enabled' | 'emailVerified'
      >
    > & { username?: string },
  ): Promise<void> {
    await this.requete<void>(`/users/${encodeURIComponent(utilisateurId)}`, {
      method: 'PUT',
      body: JSON.stringify(donnees),
    });
  }

  async definirMotDePasse(
    utilisateurId: string,
    motDePasse: string,
  ): Promise<void> {
    await this.requete<void>(
      `/users/${encodeURIComponent(utilisateurId)}/reset-password`,
      {
        method: 'PUT',
        body: JSON.stringify({
          type: 'password',
          value: motDePasse,
          temporary: false,
        }),
      },
    );
  }

  async desactiverUtilisateur(utilisateurId: string): Promise<void> {
    await this.mettreAJourUtilisateur(utilisateurId, { enabled: false });
  }

  async activerUtilisateur(utilisateurId: string): Promise<void> {
    await this.mettreAJourUtilisateur(utilisateurId, { enabled: true });
  }

  async fermerSessions(utilisateurId: string): Promise<void> {
    await this.requete<void>(
      `/users/${encodeURIComponent(utilisateurId)}/logout`,
      { method: 'POST' },
    );
  }

  async supprimerUtilisateur(utilisateurId: string): Promise<void> {
    await this.requete<void>(`/users/${encodeURIComponent(utilisateurId)}`, {
      method: 'DELETE',
    });
  }
}
