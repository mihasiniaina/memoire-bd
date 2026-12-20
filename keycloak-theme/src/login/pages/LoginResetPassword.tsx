import { useEffect, useRef, useState, type FormEvent } from "react";
import type { PageProps } from "keycloakify/login/pages/PageProps";
import { getKcClsx } from "keycloakify/login/lib/kcClsx";
import type { KcContext } from "../KcContext";
import type { I18n } from "../i18n";
import { Alert } from "../components/Alert";
import { memoire, nettoyerChamp } from "../flow";
import { MESSAGES_GMAIL, validerGmail } from "../gmail";

type Props = PageProps<Extract<KcContext, { pageId: "login-reset-password.ftl" }>, I18n>;

/**
 * login-reset-password.ftl : un seul champ « Adresse e-mail » (Gmail).
 * Quand l'écran « Vérifiez votre boîte mail » demande un renvoi, la page
 * renvoie seule l'adresse mémorisée.
 */
export default function LoginResetPassword(props: Props) {
    const { kcContext, i18n, doUseDefaultCss, Template, classes } = props;
    const { kcClsx } = getKcClsx({ doUseDefaultCss, classes });
    const { url, auth, messagesPerField, message } = kcContext;

    const formulaire = useRef<HTMLFormElement>(null);
    const [renvoi] = useState(() => memoire.consommerRenvoi() && memoire.emailReinitialisation() !== "");
    const [email, setEmail] = useState(() =>
        renvoi ? memoire.emailReinitialisation() : (auth.attemptedUsername ?? memoire.emailConnexion())
    );
    const [touche, setTouche] = useState(false);
    const [envoi, setEnvoi] = useState(renvoi);

    // Renvoi demandé depuis « Vérifiez votre boîte mail » : envoi immédiat.
    useEffect(() => {
        if (!renvoi) return;
        memoire.noterEnvoiReinitialisation(email);
        formulaire.current?.submit();
    }, [renvoi, email]);

    const erreurClient = touche ? validerGmail(email) : null;
    const erreurServeur = messagesPerField.existsError("username");

    function soumettre(event: FormEvent<HTMLFormElement>) {
        const valeur = nettoyerChamp(event.currentTarget, "username");
        setEmail(valeur);
        if (validerGmail(valeur) !== null) {
            event.preventDefault();
            setTouche(true);
            document.getElementById("username")?.focus();
            return;
        }
        memoire.noterEnvoiReinitialisation(valeur);
        setEnvoi(true);
    }

    return (
        <Template
            kcContext={kcContext}
            i18n={i18n}
            doUseDefaultCss={doUseDefaultCss}
            classes={classes}
            displayMessage={false}
            headerNode="Mot de passe oublié"
        >
            <form
                ref={formulaire}
                id="kc-reset-password-form"
                className="kcFormClass"
                action={url.loginAction}
                method="post"
                noValidate
                onSubmit={soumettre}
            >
                <div className={kcClsx("kcFormGroupClass")}>
                    <label htmlFor="username" className={kcClsx("kcLabelClass")}>
                        Adresse e-mail
                    </label>
                    <div className="cem-input-icon cem-input-icon-mail">
                        <input
                            id="username"
                            name="username"
                            type="email"
                            inputMode="email"
                            className={kcClsx("kcInputClass")}
                            placeholder="prenom.nom@gmail.com"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            onBlur={(e) => {
                                setEmail((valeur) => valeur.trim());
                                // Champ vide : signalé à l'envoi seulement.
                                if (e.target.value.trim() !== "") setTouche(true);
                            }}
                            autoFocus
                            autoComplete="username"
                            spellCheck={false}
                            aria-invalid={erreurClient !== null || erreurServeur}
                            aria-describedby="username-error"
                        />
                    </div>
                    <span id="username-error" className={kcClsx("kcInputErrorMessageClass")} aria-live="polite">
                        {erreurClient !== null ? MESSAGES_GMAIL[erreurClient] : null}
                    </span>
                </div>

                <div className={kcClsx("kcFormGroupClass", "kcFormSettingClass")}>
                    <div className={kcClsx("kcFormOptionsWrapperClass")}>
                        <a href={url.loginUrl}>Retour à la connexion</a>
                    </div>
                </div>

                {(erreurServeur || message !== undefined) && (
                    <div className="cem-form-message" aria-live="polite">
                        {erreurServeur ? (
                            <Alert type="error" html={messagesPerField.get("username")} />
                        ) : (
                            message !== undefined && <Alert type={message.type} html={message.summary} />
                        )}
                    </div>
                )}

                <div id="kc-form-buttons" className={kcClsx("kcFormGroupClass")}>
                    <input
                        disabled={envoi}
                        className={kcClsx("kcButtonClass", "kcButtonPrimaryClass", "kcButtonBlockClass", "kcButtonLargeClass")}
                        type="submit"
                        value={envoi ? "Envoi…" : "Envoyer le lien"}
                    />
                </div>
            </form>
        </Template>
    );
}
