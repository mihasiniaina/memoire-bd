import { useEffect, useState } from "react";
import { DELAI_RENVOI_MS, memoire } from "../flow";

/**
 * Après « mot de passe oublié » : l'utilisateur reste sur cet écran (pas de
 * retour automatique). « Renvoyer l'e-mail » rouvre la page de
 * réinitialisation, qui renvoie seule l'adresse mémorisée.
 */
export function CheckEmail(props: { resetUrl: string; onRetour: () => void }) {
    const { resetUrl, onRetour } = props;
    const email = memoire.emailReinitialisation();
    const [maintenant, setMaintenant] = useState(() => Date.now());
    const [renvoi, setRenvoi] = useState(false);
    const restant = Math.max(0, Math.ceil((memoire.dernierEnvoi() + DELAI_RENVOI_MS - maintenant) / 1000));

    useEffect(() => {
        if (restant === 0) return;
        const minuteur = window.setInterval(() => setMaintenant(Date.now()), 1000);
        return () => window.clearInterval(minuteur);
    }, [restant]);

    function renvoyer() {
        setRenvoi(true);
        memoire.demanderRenvoi();
        window.location.assign(resetUrl);
    }

    return (
        <div className="cem-check-mail">
            <span className="cem-check-mail-icon" aria-hidden="true" />
            <p>
                {email !== "" ? (
                    <>
                        Si un compte correspond à <strong>{email}</strong>, un lien de réinitialisation vient
                        de vous être envoyé.
                    </>
                ) : (
                    "Si un compte correspond à cette adresse, un lien de réinitialisation vient de vous être envoyé."
                )}
            </p>
            <p>Le lien est valable 15 minutes. Pensez à regarder dans les spams.</p>

            <div className="cem-actions">
                <button
                    type="button"
                    className="kcButtonClass kcButtonSecondaryClass kcButtonLargeClass"
                    disabled={restant > 0 || renvoi || email === ""}
                    onClick={renvoyer}
                    aria-live="polite"
                >
                    {renvoi ? "Envoi…" : restant > 0 ? `Renvoyer l'e-mail (${restant} s)` : "Renvoyer l'e-mail"}
                </button>
                <button type="button" className="cem-link-button" onClick={onRetour}>
                    Retour à la connexion
                </button>
            </div>
        </div>
    );
}
