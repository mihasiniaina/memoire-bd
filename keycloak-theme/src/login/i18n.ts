import { i18nBuilder } from "keycloakify/login";
import type { ThemeName } from "../kc.gen";

/** @see: https://docs.keycloakify.dev/features/i18n */
const { useI18n, ofTypeI18n } = i18nBuilder
    .withThemeName<ThemeName>()
    .withCustomTranslations({
        // Le compte est une adresse Gmail : on remplace « Courriel »
        // partout (réinitialisation, profil, vérification).
        fr: {
            email: "Gmail",
            usernameOrEmail: "Gmail",
            invalidEmailMessage: "Adresse Gmail invalide."
        },
        en: {
            email: "Gmail",
            usernameOrEmail: "Gmail",
            invalidEmailMessage: "Invalid Gmail address."
        }
    })
    .build();

type I18n = typeof ofTypeI18n;

export { useI18n, type I18n };
