import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useIsPasswordRevealed } from "keycloakify/tools/useIsPasswordRevealed";
import type { PageProps } from "keycloakify/login/pages/PageProps";
import { getKcClsx, type KcClsx } from "keycloakify/login/lib/kcClsx";
import type { KcContext } from "../KcContext";
import type { I18n } from "../i18n";
import { Alert } from "../components/Alert";
import { CheckEmail } from "../components/CheckEmail";
import {
    DELAI_SUCCES_MS,
    afficherPage,
    envoyerConnexion,
    estMessage,
    memoire,
    nettoyerChamp,
    poursuivreApresConnexion,
    retenirDemandeAutorisation
} from "../flow";
import { MESSAGES_GMAIL, validerGmail } from "../gmail";

type Props = PageProps<Extract<KcContext, { pageId: "login.ftl" }>, I18n>;

/**
 * login.ftl : identifiant = adresse Gmail, vérifiée avant l'envoi du
 * formulaire. Le BFF refait la vérification à la création de session.
 *
 * Les messages du formulaire s'affichent entre « Mot de passe oublié ? » et
 * le bouton. Deux messages de Keycloak changent l'écran :
 *  - `loginTimeout` : avertissement orange, e-mail conservé, focus sur le
 *    mot de passe ;
 *  - `emailSentMessage` (après « mot de passe oublié ») : écran
 *    « Vérifiez votre boîte mail ».
 */
export default function Login(props: Props) {
    const { kcContext, i18n, doUseDefaultCss, Template, classes } = props;
    const { kcClsx } = getKcClsx({ doUseDefaultCss, classes });
    const { realm, url, usernameHidden, login, auth, messagesPerField, message } = kcContext;
    const { msg, msgStr } = i18n;

    const expire = estMessage(kcContext, i18n, "loginTimeout");
    const [vueMail, setVueMail] = useState(() => estMessage(kcContext, i18n, "emailSentMessage"));
    const [envoi, setEnvoi] = useState(false);
    const [succes, setSucces] = useState(false);
    const [touche, setTouche] = useState(false);
    const [gmail, setGmail] = useState(() => login.username ?? (expire ? memoire.emailConnexion() : ""));

    // Page suivante reçue après un envoi en arrière-plan (même composant) :
    // on repart d'un formulaire neuf, mot de passe vidé.
    const [contexteAffiche, setContexteAffiche] = useState(kcContext);
    const [version, setVersion] = useState(0);
    if (contexteAffiche !== kcContext) {
        setContexteAffiche(kcContext);
        setVersion((v) => v + 1);
        setEnvoi(false);
        setTouche(false);
    }

    // Mémorisée au premier affichage, pour quitter Keycloak après le succès.
    useEffect(retenirDemandeAutorisation, []);

    if (vueMail) {
        return (
            <Template
                kcContext={kcContext}
                i18n={i18n}
                doUseDefaultCss={doUseDefaultCss}
                classes={classes}
                displayMessage={false}
                headerNode="Vérifiez votre boîte mail"
            >
                <CheckEmail
                    resetUrl={url.loginResetCredentialsUrl}
                    onRetour={() => setVueMail(false)}
                />
            </Template>
        );
    }

    const erreurClient = touche ? validerGmail(gmail) : null;
    // Après un succès, l'erreur de la tentative précédente ne colore plus les champs.
    const erreurServeur = !succes && messagesPerField.existsError("username", "password");

    let messageFormulaire: ReactNode = null;
    if (succes) {
        messageFormulaire = <Alert type="success">Connexion réussie. Ouverture de votre espace…</Alert>;
    } else if (erreurServeur) {
        messageFormulaire = <Alert type="error" html={messagesPerField.getFirstError("username", "password")} />;
    } else if (expire) {
        messageFormulaire = <Alert type="warning">{msgStr("loginTimeout")}</Alert>;
    } else if (message !== undefined) {
        messageFormulaire = <Alert type={message.type} html={message.summary} />;
    }

    function soumettre(event: FormEvent<HTMLFormElement>) {
        if (!usernameHidden) {
            const email = nettoyerChamp(event.currentTarget, "username");
            setGmail(email);
            if (validerGmail(email) !== null) {
                event.preventDefault();
                setTouche(true);
                document.getElementById("username")?.focus();
                return;
            }
            memoire.retenirEmailConnexion(email);
        }
        event.preventDefault();
        setEnvoi(true);
        void connecter(event.currentTarget);
    }

    /**
     * Le thème envoie lui-même le formulaire pour savoir si la connexion a
     * réussi : le message vert s'affiche ici, puis Keycloak renvoie vers
     * l'application. En cas d'échec réseau, envoi classique du formulaire.
     */
    async function connecter(form: HTMLFormElement) {
        let resultat;
        try {
            resultat = await envoyerConnexion(form);
        } catch {
            form.submit();
            return;
        }
        if (resultat.type === "page") {
            afficherPage(resultat);
            return;
        }
        setSucces(true);
        window.setTimeout(() => poursuivreApresConnexion(url.loginRestartFlowUrl), DELAI_SUCCES_MS);
    }

    return (
        <Template
            kcContext={kcContext}
            i18n={i18n}
            doUseDefaultCss={doUseDefaultCss}
            classes={classes}
            displayMessage={false}
            headerNode="Connexion"
        >
            {realm.password && (
                <form
                    id="kc-form-login"
                    className="kcFormClass"
                    action={url.loginAction}
                    method="post"
                    noValidate
                    onSubmit={soumettre}
                >
                    {!usernameHidden && (
                        <div className={kcClsx("kcFormGroupClass")}>
                            <label htmlFor="username" className={kcClsx("kcLabelClass")}>
                                Gmail
                            </label>
                            <div className="cem-input-icon cem-input-icon-mail">
                                <input
                                    id="username"
                                    name="username"
                                    type="email"
                                    inputMode="email"
                                    className={kcClsx("kcInputClass")}
                                    placeholder="prenom.nom@gmail.com"
                                    value={gmail}
                                    onChange={(e) => setGmail(e.target.value)}
                                    onBlur={(e) => {
                                        setGmail((valeur) => valeur.trim());
                                        // Champ vide : signalé à l'envoi seulement (un message ici
                                        // décalerait le lien « Mot de passe oublié ? » sous le clic).
                                        if (e.target.value.trim() !== "") setTouche(true);
                                    }}
                                    autoFocus={!expire}
                                    autoComplete="username"
                                    spellCheck={false}
                                    aria-invalid={erreurClient !== null || erreurServeur}
                                    aria-describedby="username-error"
                                />
                            </div>
                            <span
                                id="username-error"
                                className={kcClsx("kcInputErrorMessageClass")}
                                aria-live="polite"
                            >
                                {erreurClient !== null ? MESSAGES_GMAIL[erreurClient] : null}
                            </span>
                        </div>
                    )}

                    <div className={kcClsx("kcFormGroupClass")}>
                        <label htmlFor="password" className={kcClsx("kcLabelClass")}>
                            {msg("password")}
                        </label>
                        <PasswordInput
                            key={version}
                            kcClsx={kcClsx}
                            i18n={i18n}
                            invalide={erreurServeur}
                            focus={expire || usernameHidden === true}
                        />
                    </div>

                    <div className={kcClsx("kcFormGroupClass", "kcFormSettingClass")}>
                        <div id="kc-form-options">
                            {realm.rememberMe && !usernameHidden && (
                                <label className="kcCheckLabelClass">
                                    <input
                                        id="rememberMe"
                                        name="rememberMe"
                                        type="checkbox"
                                        className="kcCheckClass"
                                        defaultChecked={!!login.rememberMe}
                                    />{" "}
                                    {msg("rememberMe")}
                                </label>
                            )}
                        </div>
                        <div className={kcClsx("kcFormOptionsWrapperClass")}>
                            {realm.resetPasswordAllowed && (
                                <a href={url.loginResetCredentialsUrl}>{msg("doForgotPassword")}</a>
                            )}
                        </div>
                    </div>

                    {messageFormulaire !== null && (
                        <div className="cem-form-message" aria-live="polite">
                            {messageFormulaire}
                        </div>
                    )}

                    <div id="kc-form-buttons" className={kcClsx("kcFormGroupClass")}>
                        <input type="hidden" id="id-hidden-input" name="credentialId" value={auth.selectedCredential} />
                        <input
                            disabled={envoi}
                            className={kcClsx(
                                "kcButtonClass",
                                "kcButtonPrimaryClass",
                                "kcButtonBlockClass",
                                "kcButtonLargeClass"
                            )}
                            name="login"
                            id="kc-login"
                            type="submit"
                            value={succes ? "Redirection…" : envoi ? "Connexion…" : msgStr("doLogIn")}
                        />
                    </div>
                </form>
            )}
        </Template>
    );
}

/**
 * Champ mot de passe + bouton afficher/masquer. Composant séparé : le hook
 * cherche l'input dans le DOM au montage, il doit donc être monté avec lui.
 */
function PasswordInput(props: { kcClsx: KcClsx; i18n: I18n; invalide: boolean; focus: boolean }) {
    const { kcClsx, i18n, invalide, focus } = props;
    const { msgStr } = i18n;
    const { isPasswordRevealed, toggleIsPasswordRevealed } = useIsPasswordRevealed({
        passwordInputId: "password"
    });

    return (
        <div className={kcClsx("kcInputGroup")}>
            <input
                id="password"
                name="password"
                type="password"
                className={kcClsx("kcInputClass")}
                autoComplete="current-password"
                autoFocus={focus}
                aria-invalid={invalide}
            />
            <button
                type="button"
                className={kcClsx("kcFormPasswordVisibilityButtonClass")}
                aria-label={msgStr(isPasswordRevealed ? "hidePassword" : "showPassword")}
                aria-controls="password"
                onClick={toggleIsPasswordRevealed}
            >
                <i
                    className={kcClsx(
                        isPasswordRevealed
                            ? "kcFormPasswordVisibilityIconHide"
                            : "kcFormPasswordVisibilityIconShow"
                    )}
                    aria-hidden
                />
            </button>
        </div>
    );
}
