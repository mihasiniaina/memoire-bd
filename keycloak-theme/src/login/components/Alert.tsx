import { clsx } from "keycloakify/tools/clsx";
import { kcSanitize } from "keycloakify/lib/kcSanitize";

export type AlertType = "success" | "warning" | "error" | "info";

/**
 * Message de formulaire. `html` vient de Keycloak (déjà traduit, peut
 * contenir des liens) : il est assaini avant l'affichage.
 */
export function Alert(props: { type: AlertType; html?: string; children?: React.ReactNode }) {
    const { type, html, children } = props;
    return (
        <div className={clsx("cem-alert", `cem-alert-${type}`)} role={type === "error" ? "alert" : "status"}>
            <span className="cem-alert-icon" aria-hidden="true" />
            {html !== undefined ? (
                <span className="cem-alert-text" dangerouslySetInnerHTML={{ __html: kcSanitize(html) }} />
            ) : (
                <span className="cem-alert-text">{children}</span>
            )}
        </div>
    );
}
