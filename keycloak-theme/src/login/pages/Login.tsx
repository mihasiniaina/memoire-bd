import { useState, type FormEvent } from "react";
import { kcSanitize } from "keycloakify/lib/kcSanitize";
import { useIsPasswordRevealed } from "keycloakify/tools/useIsPasswordRevealed";
import type { PageProps } from "keycloakify/login/pages/PageProps";
import { getKcClsx, type KcClsx } from "keycloakify/login/lib/kcClsx";
import type { KcContext } from "../KcContext";
import type { I18n } from "../i18n";
import { MESSAGES_GMAIL, validerGmail } from "../gmail";

type Props = PageProps<Extract<KcContext, { pageId: "login.ftl" }>, I18n>;

/**
 * login.ftl : identifiant = adresse Gmail, vérifiée avant l'envoi du
 * formulaire. Le BFF refait la vérification à la création de session.
 */
export default function Login(props: Props) {
    const { kcContext, i18n, doUseDefaultCss, Template, classes } = props;
    const { kcClsx } = getKcClsx({ doUseDefaultCss, classes });
    const { realm, url, usernameHidden, login, auth, messagesPerField } = kcContext;
    const { msg, msgStr } = i18n;

    const [envoi, setEnvoi] = useState(false);
    const [touche, setTouche] = useState(false);
    const [gmail, setGmail] = useState(login.username ?? "");

    const erreurClient = touche ? validerGmail(gmail) : null;
    const erreurServeur = messagesPerField.existsError("username", "password");

    function soumettre(event: FormEvent<HTMLFormElement>) {
        if (!usernameHidden && validerGmail(gmail) !== null) {
            event.preventDefault();
            setTouche(true);
            document.getElementById("username")?.focus();
            return;
        }
        setEnvoi(true);
    }

    return (
        <Template
            kcContext={kcContext}
            i18n={i18n}
            doUseDefaultCss={doUseDefaultCss}
            classes={classes}
            displayMessage={!erreurServeur}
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
                                    onBlur={() => setTouche(true)}
                                    autoFocus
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
                                {erreurClient !== null ? (
                                    MESSAGES_GMAIL[erreurClient]
                                ) : erreurServeur ? (
                                    <span
                                        dangerouslySetInnerHTML={{
                                            __html: kcSanitize(
                                                messagesPerField.getFirstError("username", "password")
                                            )
                                        }}
                                    />
                                ) : null}
                            </span>
                        </div>
                    )}

                    <div className={kcClsx("kcFormGroupClass")}>
                        <label htmlFor="password" className={kcClsx("kcLabelClass")}>
                            {msg("password")}
                        </label>
                        <PasswordInput kcClsx={kcClsx} i18n={i18n} invalide={erreurServeur} />
                        {usernameHidden && erreurServeur && (
                            <span
                                className={kcClsx("kcInputErrorMessageClass")}
                                aria-live="polite"
                                dangerouslySetInnerHTML={{
                                    __html: kcSanitize(messagesPerField.getFirstError("username", "password"))
                                }}
                            />
                        )}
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
                            value={envoi ? "Connexion…" : msgStr("doLogIn")}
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
function PasswordInput(props: { kcClsx: KcClsx; i18n: I18n; invalide: boolean }) {
    const { kcClsx, i18n, invalide } = props;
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
