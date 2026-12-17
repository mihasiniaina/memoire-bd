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

/** Phrases décoratives affichées en filigrane derrière le formulaire. */
const TEXTES_FOND = [
    "Demandes de prise en charge",
    "Suivi des remboursements",
    "Agents et familles",
    "Bénéficiaires",
    "Prestataires de santé",
    "Attestations médicales",
    "Référentiels et structures",
    "Journal d'activité",
    "Notifications en temps réel",
    "Accès sécurisé et confidentiel"
];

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
            <div className="cem-backdrop" aria-hidden="true">
                <p className="cem-backdrop-mark">CEM</p>
                <ul className="cem-backdrop-lines">
                    {TEXTES_FOND.map((texte, i) => (
                        <li key={texte} style={{ ["--i" as string]: i }}>
                            {texte}
                        </li>
                    ))}
                </ul>
            </div>

            <main className="cem-shell">
                <section className="cem-panel">
                    <div className="cem-panel-brand">
                        <img
                            className="cem-logo"
                            src={LOGO_URL}
                            alt="Caisse d'Épargne de Madagascar"
                        />
                        <div>
                            <p className="cem-panel-brand-name">
                                Caisse d'Épargne de Madagascar
                            </p>
                            <p className="cem-panel-brand-app">
                                Espace Frais Médicaux
                            </p>
                        </div>
                    </div>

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
            return "Connectez-vous avec votre adresse Gmail pour accéder à votre espace.";
        case "login-update-profile.ftl":
            return "Complétez votre profil pour finaliser l'activation de votre compte.";
        case "login-update-password.ftl":
            return "Choisissez un mot de passe robuste pour sécuriser votre compte.";
        case "login-verify-email.ftl":
            return "Vérifiez votre adresse Gmail pour continuer.";
        case "login-reset-password.ftl":
            return "Saisissez votre adresse Gmail pour recevoir un lien de réinitialisation.";
        default:
            return null;
    }
}
