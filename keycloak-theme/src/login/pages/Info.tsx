import { kcSanitize } from "keycloakify/lib/kcSanitize";
import type { PageProps } from "keycloakify/login/pages/PageProps";
import type { KcContext } from "../KcContext";
import type { I18n } from "../i18n";

type InfoKcContext = Extract<KcContext, { pageId: "info.ftl" }>;

export default function Info({
    kcContext,
    i18n,
    doUseDefaultCss,
    Template,
    classes
}: PageProps<InfoKcContext, I18n>) {
    const { advancedMsgStr, msg } = i18n;
    const {
        messageHeader,
        message,
        requiredActions,
        skipLink,
        pageRedirectUri,
        actionUri,
        client
    } = kcContext;

    const titre = messageHeader
        ? advancedMsgStr(messageHeader)
        : (message.summary?.trim() ?? "");

    let instruction = messageHeader ? (message.summary?.trim() ?? "") : "";
    if (requiredActions) {
        const actions = requiredActions
            .map((requiredAction) =>
                advancedMsgStr(`requiredAction.${requiredAction}`)
            )
            .join(", ");
        instruction += `${instruction ? " " : ""}<b>${actions}</b>`;
    }

    return (
        <Template
            kcContext={kcContext}
            i18n={i18n}
            doUseDefaultCss={doUseDefaultCss}
            classes={classes}
            displayMessage={false}
            headerNode={
                <span
                    dangerouslySetInnerHTML={{
                        __html: kcSanitize(titre)
                    }}
                />
            }
        >
            <div id="kc-info-message">
                {instruction !== "" && (
                    <p
                        className="instruction"
                        dangerouslySetInnerHTML={{
                            __html: kcSanitize(instruction)
                        }}
                    />
                )}

                {!skipLink &&
                    (pageRedirectUri ? (
                        <p>
                            <a href={pageRedirectUri}>
                                {msg("backToApplication")}
                            </a>
                        </p>
                    ) : actionUri ? (
                        <p>
                            <a href={actionUri}>{msg("proceedWithAction")}</a>
                        </p>
                    ) : client.baseUrl ? (
                        <p>
                            <a href={client.baseUrl}>
                                {msg("backToApplication")}
                            </a>
                        </p>
                    ) : null)}
            </div>
        </Template>
    );
}
