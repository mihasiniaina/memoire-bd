import { useEffect } from "react";
import { clsx } from "keycloakify/tools/clsx";
import { kcSanitize } from "keycloakify/lib/kcSanitize";
import { getKcClsx } from "keycloakify/login/lib/kcClsx";
import { useSetClassName } from "keycloakify/tools/useSetClassName";
import { useInitialize } from "keycloakify/login/Template.useInitialize";
import type { TemplateProps } from "keycloakify/login/TemplateProps";
import type { I18n } from "./i18n";
import type { KcContext } from "./KcContext";

const LOGO_URL = `${import.meta.env.BASE_URL}img/logo-cem.png`;

export default function Template(props: TemplateProps<KcContext, I18n>) {
    const {
        displayInfo = false,
        displayMessage = true,
        displayRequiredFields = false,
        headerNode,
        socialProvidersNode = null,
        infoNode = null,
        documentTitle,
        bodyClassName,
        kcContext,
        i18n,
        doUseDefaultCss,
        classes,
        children
    } = props;

    const { kcClsx } = getKcClsx({ doUseDefaultCss, classes });
    const { msg, msgStr, currentLanguage, enabledLanguages } = i18n;
    const { realm, auth, url, message, isAppInitiatedAction } = kcContext;

    useEffect(() => {
        document.title =
            documentTitle ??
            msgStr("loginTitle", realm.displayName || realm.name);
    }, [documentTitle, msgStr, realm.displayName, realm.name]);

    useSetClassName({
        qualifiedName: "html",
        className: "cem-html"
    });

    useSetClassName({
        qualifiedName: "body",
        className: clsx("cem-body", bodyClassName)
    });

    const { isReadyToRender } = useInitialize({
        kcContext,
        doUseDefaultCss
    });

    if (!isReadyToRender) {
        return null;
    }

    const sousTitre = getSousTitre(kcContext.pageId);

    return (
        <div className="cem-page">
            <div
                className="cem-decoration cem-decoration-left"
                aria-hidden="true"
            />
            <div
                className="cem-decoration cem-decoration-right"
                aria-hidden="true"
            />

            <main className="cem-shell">
                <aside className="cem-brand">
                    <div className="cem-brand-content">
                        <div className="cem-logo-card">
                            <img
                                className="cem-logo"
                                src={LOGO_URL}
                                alt="Caisse d'Épargne Madagascar"
                            />
                        </div>

                        <p className="cem-brand-eyebrow">
                            Caisse d'Épargne Madagascar
                        </p>
                        <h2 className="cem-brand-title">
                            Espace Frais Médicaux
                        </h2>
                        <p className="cem-brand-text">
                            Votre espace sécurisé pour gérer vos demandes de
                            prise en charge et suivre vos remboursements en
                            toute sérénité.
                        </p>

                        <ul className="cem-brand-list">
                            <li>Demandes de prise en charge centralisées</li>
                            <li>Suivi des remboursements en toute transparence</li>
                            <li>Accès sécurisé et confidentiel</li>
                        </ul>
                    </div>

                    <p className="cem-brand-foot">
                        <span className="cem-lock" aria-hidden="true" />
                        Accès réservé aux collaborateurs CEM
                    </p>
                </aside>

                <section className="cem-panel">
                    <header className="cem-panel-head">
                        <div className="cem-heading">
                            <p className="cem-panel-eyebrow">
                                Espace sécurisé
                            </p>

                            {auth !== undefined &&
                            auth.showUsername &&
                            !auth.showResetCredentials ? (
                                <div id="kc-username" className="cem-username">
                                    <span className="cem-username-label">
                                        {auth.attemptedUsername}
                                    </span>
                                    <a
                                        id="reset-login"
                                        className="cem-username-reset"
                                        href={url.loginRestartFlowUrl}
                                        aria-label={msgStr(
                                            "restartLoginTooltip"
                                        )}
                                    >
                                        {msg("restartLoginTooltip")}
                                    </a>
                                </div>
                            ) : (
                                <h1 id="kc-page-title">{headerNode}</h1>
                            )}

                            {sousTitre !== null && (
                                <p className="cem-panel-subtitle">{sousTitre}</p>
                            )}
                        </div>

                        {enabledLanguages.length > 1 && (
                            <div id="kc-locale" className="cem-locale">
                                <div id="kc-locale-wrapper">
                                    <div
                                        id="kc-locale-dropdown"
                                        className={clsx(
                                            "menu-button-links",
                                            kcClsx("kcLocaleDropDownClass")
                                        )}
                                    >
                                        <button
                                            tabIndex={1}
                                            id="kc-current-locale-link"
                                            aria-label={msgStr("languages")}
                                            aria-haspopup="true"
                                            aria-expanded="false"
                                            aria-controls="language-switch1"
                                            type="button"
                                        >
                                            <span
                                                className="cem-globe"
                                                aria-hidden="true"
                                            />
                                            {currentLanguage.label}
                                        </button>
                                        <ul
                                            role="menu"
                                            tabIndex={-1}
                                            aria-labelledby="kc-current-locale-link"
                                            aria-activedescendant=""
                                            id="language-switch1"
                                            className={kcClsx(
                                                "kcLocaleListClass"
                                            )}
                                        >
                                            {enabledLanguages.map(
                                                (
                                                    {
                                                        languageTag,
                                                        label,
                                                        href
                                                    },
                                                    i
                                                ) => (
                                                    <li
                                                        key={languageTag}
                                                        role="none"
                                                    >
                                                        <a
                                                            role="menuitem"
                                                            id={`language-${
                                                                i + 1
                                                            }`}
                                                            href={href}
                                                        >
                                                            {label}
                                                        </a>
                                                    </li>
                                                )
                                            )}
                                        </ul>
                                    </div>
                                </div>
                            </div>
                        )}
                    </header>

                    <div id="kc-content" className="cem-content">
                        {displayRequiredFields && (
                            <p className="cem-required-fields">
                                <span aria-hidden="true">*</span>{" "}
                                {msg("requiredFields")}
                            </p>
                        )}

                        {displayMessage &&
                            message !== undefined &&
                            (message.type !== "warning" ||
                                !isAppInitiatedAction) && (
                                <div
                                    className={clsx(
                                        "cem-alert",
                                        `cem-alert-${message.type}`
                                    )}
                                    role="alert"
                                >
                                    <span
                                        className="cem-alert-icon"
                                        aria-hidden="true"
                                    />
                                    <span
                                        className="cem-alert-text"
                                        dangerouslySetInnerHTML={{
                                            __html: kcSanitize(
                                                message.summary
                                            )
                                        }}
                                    />
                                </div>
                            )}

                        {children}

                        {auth !== undefined &&
                            auth.showTryAnotherWayLink && (
                                <form
                                    id="kc-select-try-another-way-form"
                                    action={url.loginAction}
                                    method="post"
                                    className="cem-try-another"
                                >
                                    <input
                                        type="hidden"
                                        name="tryAnotherWay"
                                        value="on"
                                    />
                                    <a
                                        href="#"
                                        id="try-another-way"
                                        onClick={(event) => {
                                            document.forms
                                                .namedItem(
                                                    "kc-select-try-another-way-form"
                                                )
                                                ?.requestSubmit();
                                            event.preventDefault();
                                            return false;
                                        }}
                                    >
                                        {msg("doTryAnotherWay")}
                                    </a>
                                </form>
                            )}

                        {socialProvidersNode}

                        {displayInfo && (
                            <div id="kc-info" className="cem-info">
                                <div id="kc-info-wrapper">{infoNode}</div>
                            </div>
                        )}
                    </div>

                    <footer className="cem-panel-foot">
                        <span>
                            © {new Date().getFullYear()} Caisse d'Épargne
                            Madagascar
                        </span>
                        <span className="cem-panel-foot-label">
                            Frais médicaux
                        </span>
                    </footer>
                </section>
            </main>
        </div>
    );
}

function getSousTitre(pageId: KcContext["pageId"]): string | null {
    switch (pageId) {
        case "login.ftl":
            return "Connectez-vous avec votre adresse e-mail professionnelle pour accéder à votre espace.";
        case "login-update-profile.ftl":
            return "Complétez votre profil pour finaliser l'activation de votre compte.";
        case "login-update-password.ftl":
            return "Choisissez un mot de passe robuste pour sécuriser votre compte.";
        case "login-verify-email.ftl":
            return "Vérifiez votre adresse e-mail pour continuer.";
        case "login-reset-password.ftl":
            return "Saisissez votre adresse e-mail pour recevoir un lien de réinitialisation.";
        default:
            return null;
    }
}
