/**
 * Validation Gmail côté client. Miroir de src/common/utils/gmail.ts (backend) :
 * garder les deux motifs identiques.
 */
export const GMAIL_REGEX =
    /^(?!\.)(?!.*\.\.)[a-z0-9.]{5,29}[a-z0-9](\+[a-z0-9._-]+)?@gmail\.com$/;

export type ErreurGmail = "vide" | "domaine" | "format" | null;

export function validerGmail(valeur: string): ErreurGmail {
    const email = valeur.trim().toLowerCase();
    if (email === "") return "vide";
    if (!email.endsWith("@gmail.com")) return "domaine";
    if (!GMAIL_REGEX.test(email)) return "format";
    return null;
}

export const MESSAGES_GMAIL: Record<Exclude<ErreurGmail, null>, string> = {
    vide: "Saisissez votre adresse Gmail.",
    domaine: "Seules les adresses se terminant par @gmail.com sont acceptées.",
    format: "Adresse Gmail invalide (6 à 30 caractères : lettres, chiffres et points)."
};
