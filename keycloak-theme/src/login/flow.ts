import type { KcContext } from "./KcContext";
import type { I18n } from "./i18n";

/**
 * Mémoire du parcours de connexion dans l'onglet (sessionStorage) :
 * l'e-mail saisi survit à l'expiration de la page de connexion et sert au
 * renvoi du lien de réinitialisation.
 */
const CLE_EMAIL = "cem.login.email";
const CLE_RESET_EMAIL = "cem.reset.email";
const CLE_RESET_ENVOI = "cem.reset.sent-at";
const CLE_RESET_RENVOI = "cem.reset.resend";

/** Délai minimal entre deux envois du lien de réinitialisation. */
export const DELAI_RENVOI_MS = 60_000;

function stockage(): Storage | null {
    try {
        return window.sessionStorage;
    } catch {
        return null;
    }
}

export const memoire = {
    emailConnexion: () => stockage()?.getItem(CLE_EMAIL) ?? "",
    retenirEmailConnexion: (email: string) => stockage()?.setItem(CLE_EMAIL, email),

    emailReinitialisation: () => stockage()?.getItem(CLE_RESET_EMAIL) ?? "",
    /** Appelé à chaque envoi du formulaire « mot de passe oublié ». */
    noterEnvoiReinitialisation(email: string) {
        stockage()?.setItem(CLE_RESET_EMAIL, email);
        stockage()?.setItem(CLE_RESET_ENVOI, String(Date.now()));
    },
    dernierEnvoi: () => Number(stockage()?.getItem(CLE_RESET_ENVOI) ?? 0),

    demanderRenvoi: () => stockage()?.setItem(CLE_RESET_RENVOI, "1"),
    /** Lu une seule fois par la page de réinitialisation. */
    consommerRenvoi(): boolean {
        const store = stockage();
        if (store === null) return false;
        const demande = store.getItem(CLE_RESET_RENVOI) !== null;
        store.removeItem(CLE_RESET_RENVOI);
        return demande;
    }
};

/**
 * Keycloak transmet ses messages déjà traduits : on les reconnaît en les
 * comparant au texte que ce thème leur donne (i18n.ts).
 */
export function estMessage(kcContext: KcContext, i18n: I18n, cle: "loginTimeout" | "emailSentMessage"): boolean {
    const resume = kcContext.message?.summary?.trim();
    return resume !== undefined && resume === i18n.msgStr(cle).trim();
}

/** Retire les espaces autour de l'e-mail avant l'envoi natif du formulaire. */
export function nettoyerChamp(form: HTMLFormElement, nom: string): string {
    const champ = form.elements.namedItem(nom);
    if (!(champ instanceof HTMLInputElement)) return "";
    champ.value = champ.value.trim();
    return champ.value;
}

/* ------------------------------------------------------------------ */
/* Connexion envoyée par le thème                                     */
/* ------------------------------------------------------------------ */

const CLE_AUTORISATION = "cem.login.authorization-url";

/** Temps d'affichage du message « Connexion réussie » avant de quitter Keycloak. */
export const DELAI_SUCCES_MS = 900;

/**
 * Retient la demande d'autorisation OIDC qui a ouvert la page de connexion
 * (`…/protocol/openid-connect/auth?…`). La rejouer une fois connecté laisse
 * Keycloak reconnaître la session et renvoyer vers l'application.
 */
export function retenirDemandeAutorisation(): void {
    if (window.location.pathname.endsWith("/protocol/openid-connect/auth")) {
        stockage()?.setItem(CLE_AUTORISATION, window.location.href);
    }
}

export type ResultatConnexion =
    | { type: "succes" }
    | { type: "page"; html: string; url: string };

/**
 * Envoie le formulaire sans suivre la redirection : une redirection signifie
 * que Keycloak a accepté les identifiants (la réponse, opaque, ne dit pas
 * où elle mène ; le cookie de session est tout de même enregistré). Toute
 * autre réponse est la page suivante (erreur, action requise…).
 */
export async function envoyerConnexion(form: HTMLFormElement): Promise<ResultatConnexion> {
    const corps = new URLSearchParams();
    new FormData(form).forEach((valeur, nom) => {
        if (typeof valeur === "string") corps.append(nom, valeur);
    });
    const reponse = await fetch(form.action, {
        method: "POST",
        body: corps,
        credentials: "include",
        redirect: "manual"
    });
    if (reponse.type === "opaqueredirect") return { type: "succes" };
    return { type: "page", html: await reponse.text(), url: reponse.url };
}

/** Quitte Keycloak après le succès : la demande d'origine, sinon le redémarrage du parcours. */
export function poursuivreApresConnexion(urlRedemarrage: string): void {
    const origine = stockage()?.getItem(CLE_AUTORISATION);
    stockage()?.removeItem(CLE_AUTORISATION);
    window.location.replace(origine ?? urlRedemarrage);
}

/** Événement écouté par KcApp pour réafficher le thème avec un nouveau contexte. */
export const EVENEMENT_CONTEXTE = "cem:kc-context";


/**
 * Affiche la page renvoyée par Keycloak sans recharger le navigateur : son
 * script en ligne (`const kcContext = …`, servi par Keycloak lui-même) est
 * évalué dans une portée de fonction, puis le thème se réaffiche avec ce
 * contexte. Sans ce script, on charge simplement l'adresse de la réponse.
 */
export function afficherPage(resultat: { html: string; url: string }): void {
    const doc = new DOMParser().parseFromString(resultat.html, "text/html");
    const script = [...doc.querySelectorAll("script:not([src])")].find((el) =>
        el.textContent?.includes("const kcContext")
    );
    if (script?.textContent == null) {
        window.location.assign(resultat.url);
        return;
    }
    const kcContext: unknown = new Function(`${script.textContent}\nreturn kcContext;`)();
    if (resultat.url !== "") window.history.replaceState(null, "", resultat.url);
    if (doc.title !== "") document.title = doc.title;
    window.dispatchEvent(new CustomEvent(EVENEMENT_CONTEXTE, { detail: kcContext }));
}
