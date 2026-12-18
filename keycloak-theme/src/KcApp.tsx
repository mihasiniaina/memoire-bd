import { useEffect, useState } from "react";
import { KcPage, type KcContext } from "./kc.gen";
import { EVENEMENT_CONTEXTE } from "./login/flow";

/**
 * Page Keycloak courante. Le formulaire de connexion est envoyé en arrière-
 * plan (voir login/flow.ts) : la page suivante arrive par EVENEMENT_CONTEXTE.
 * Pas de nouvelle clé : Keycloakify recharge la page si son Template est
 * monté une seconde fois. Chaque page remet elle-même son état à zéro.
 */
export function KcApp() {
    const [kcContext, setKcContext] = useState(window.kcContext);

    useEffect(() => {
        const remplacer = (event: Event) => {
            const kcContext = (event as CustomEvent<KcContext>).detail;
            window.kcContext = kcContext;
            setKcContext(kcContext);
        };
        window.addEventListener(EVENEMENT_CONTEXTE, remplacer);
        return () => window.removeEventListener(EVENEMENT_CONTEXTE, remplacer);
    }, []);

    return !kcContext ? <h1>No Keycloak Context</h1> : <KcPage kcContext={kcContext} />;
}
