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
            invalidEmailMessage: "Adresse Gmail invalide.",
            // Même message pour un compte inconnu ou un mauvais mot de passe.
            invalidUserMessage: "Identifiants invalides.",
            // Textes fixes : les pages les reconnaissent (voir flow.ts).
            loginTimeout:
                "Votre session de connexion a expiré. Saisissez à nouveau votre mot de passe.",
            emailSentMessage:
                "Si un compte correspond à cette adresse, un lien de réinitialisation vient d'être envoyé.",
            doForgotPassword: "Mot de passe oublié ?"
        },
        en: {
            email: "Gmail",
            usernameOrEmail: "Gmail",
            invalidEmailMessage: "Invalid Gmail address.",
            invalidUserMessage: "Invalid credentials.",
            loginTimeout: "Your login session has expired. Please enter your password again.",
            emailSentMessage: "If an account matches this address, a reset link has just been sent.",
            doForgotPassword: "Forgot password?"
        }
    })
    .build();

type I18n = typeof ofTypeI18n;

export { useI18n, type I18n };
