import type { PageProps } from "keycloakify/login/pages/PageProps";
import type { KcContext } from "../KcContext";
import type { I18n } from "../i18n";
import { Alert } from "../components/Alert";

type Props = PageProps<Extract<KcContext, { pageId: "error.ftl" }>, I18n>;

/** error.ftl : erreur bloquante (lien expiré, client inconnu…). */
export default function Error(props: Props) {
    const { kcContext, i18n, doUseDefaultCss, Template, classes } = props;
    const { message, client, skipLink } = kcContext;

    return (
        <Template
            kcContext={kcContext}
            i18n={i18n}
            doUseDefaultCss={doUseDefaultCss}
            classes={classes}
            displayMessage={false}
            headerNode="Une erreur est survenue"
        >
            <div className="cem-check-mail">
                <Alert type="error" html={message.summary} />
                {!skipLink && client?.baseUrl !== undefined && (
                    <div className="cem-actions">
                        <a
                            id="backToApplication"
                            className="kcButtonClass kcButtonPrimaryClass kcButtonLargeClass"
                            href={client.baseUrl}
                        >
                            Retour à l’application
                        </a>
                    </div>
                )}
            </div>
        </Template>
    );
}
