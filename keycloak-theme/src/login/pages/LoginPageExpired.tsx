import type { PageProps } from "keycloakify/login/pages/PageProps";
import type { KcContext } from "../KcContext";
import type { I18n } from "../i18n";

type Props = PageProps<Extract<KcContext, { pageId: "login-page-expired.ftl" }>, I18n>;

/** login-page-expired.ftl : la page de connexion a été ouverte trop longtemps. */
export default function LoginPageExpired(props: Props) {
    const { kcContext, i18n, doUseDefaultCss, Template, classes } = props;
    const { url } = kcContext;

    return (
        <Template
            kcContext={kcContext}
            i18n={i18n}
            doUseDefaultCss={doUseDefaultCss}
            classes={classes}
            displayMessage={false}
            headerNode="Page expirée"
        >
            <div className="cem-check-mail">
                <p>Cette page de connexion est restée ouverte trop longtemps. Reprenez là où vous en étiez.</p>
                <div className="cem-actions">
                    <a
                        id="loginContinueLink"
                        className="kcButtonClass kcButtonPrimaryClass kcButtonLargeClass"
                        href={url.loginAction}
                    >
                        Continuer
                    </a>
                    <a id="loginRestartLink" href={url.loginRestartFlowUrl}>
                        Recommencer la connexion
                    </a>
                </div>
            </div>
        </Template>
    );
}
