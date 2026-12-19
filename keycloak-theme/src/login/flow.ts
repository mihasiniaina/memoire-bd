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
