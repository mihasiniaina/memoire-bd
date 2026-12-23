/**
 * Traduction des messages par défaut de class-validator, des pipes Nest et de Multer
 * (D18). Nos propres messages, déjà en français, ne correspondent à aucun motif et
 * passent tels quels.
 */

type Regle = [RegExp, (...groupes: string[]) => string];

const champ = (p: string) => `Le champ « ${p} »`;

/** Messages class-validator : « <propriété> <règle> ». */
const REGLES_CHAMP: [RegExp, (p: string, ...g: string[]) => string][] = [
  [/^(\S+) should not be empty$/, (p) => `${champ(p)} est obligatoire.`],
  [/^(\S+) should not be null or undefined$/, (p) => `${champ(p)} est obligatoire.`],
  [/^(\S+) must be a string$/, (p) => `${champ(p)} doit être un texte.`],
  [/^(\S+) must be an integer number$/, (p) => `${champ(p)} doit être un nombre entier.`],
  [/^(\S+) must be a number conforming to the specified constraints$/, (p) => `${champ(p)} doit être un nombre.`],
  [/^(\S+) must be a (?:number|numeric) string$/, (p) => `${champ(p)} doit être un nombre.`],
  [/^(\S+) must be a positive number$/, (p) => `${champ(p)} doit être un nombre positif.`],
  [/^(\S+) must not be less than (\S+)$/, (p, n) => `${champ(p)} doit être supérieur ou égal à ${n}.`],
  [/^(\S+) must not be greater than (\S+)$/, (p, n) => `${champ(p)} doit être inférieur ou égal à ${n}.`],
  [/^(\S+) must be longer than or equal to (\d+) characters?$/, (p, n) => `${champ(p)} doit contenir au moins ${n} caractère(s).`],
  [/^(\S+) must be shorter than or equal to (\d+) characters?$/, (p, n) => `${champ(p)} ne doit pas dépasser ${n} caractères.`],
  [/^(\S+) must be an email$/, (p) => `${champ(p)} doit être une adresse e-mail valide.`],
  [/^(\S+) must be one of the following values: (.*)$/, (p, v) => `${champ(p)} doit valoir l’une des valeurs suivantes : ${v}.`],
  [/^(\S+) must be a valid enum value$/, (p) => `${champ(p)} a une valeur non autorisée.`],
  [/^(\S+) must be a valid ISO 8601 date string$/, (p) => `${champ(p)} doit être une date valide (AAAA-MM-JJ).`],
  [/^(\S+) must be a Date instance$/, (p) => `${champ(p)} doit être une date valide.`],
  [/^(\S+) must be a boolean value$/, (p) => `${champ(p)} doit valoir vrai ou faux.`],
  [/^(\S+) must be an array$/, (p) => `${champ(p)} doit être une liste.`],
  [/^(\S+) should not contain duplicate values$/, (p) => `${champ(p)} contient des doublons.`],
  [/^(\S+) must contain at least (\d+) elements?$/, (p, n) => `${champ(p)} doit contenir au moins ${n} élément(s).`],
  [/^(\S+) must match .* regular expression$/, (p) => `${champ(p)} a un format invalide.`],
  [/^(\S+) must be a UUID$/, (p) => `${champ(p)} doit être un identifiant valide.`],
  [/^(\S+) must be an object$/, (p) => `${champ(p)} doit être un objet.`],
  [/^nested property (\S+) must be either object or array$/, (p) => `${champ(p)} doit être un objet ou une liste.`],
  [/^property (\S+) should not exist$/, (p) => `${champ(p)} n’est pas attendu.`],
];

/** Messages des pipes Nest, de Multer et du parseur JSON. */
const REGLES_GENERALES: Regle[] = [
  [/^Validation failed \(numeric string is expected\)$/, () => 'Un nombre entier est attendu.'],
  [/^Validation failed \(boolean string is expected\)$/, () => 'Une valeur vrai/faux est attendue.'],
  [/^Validation failed \(uuid .*is expected\)$/, () => 'Un identifiant valide est attendu.'],
  [/^Validation failed \(enum string is expected\)$/, () => 'Valeur non autorisée.'],
  [/^Validation failed \(parsable array expected\)$/, () => 'Une liste est attendue.'],
  [/^File too large$/, () => 'Fichier trop volumineux.'],
  [/^Too many files$/, () => 'Trop de fichiers envoyés.'],
  [/^Unexpected field(?: - .*)?$/, () => 'Fichier envoyé dans un champ inattendu.'],
  [/^File is required$/, () => 'Le fichier est obligatoire.'],
  [/(?:Unexpected token|in JSON at position|is not valid JSON)/, () => 'Le corps de la requête n’est pas un JSON valide.'],
];

/** Traduit un message s'il correspond à un message par défaut connu ; sinon le renvoie tel quel. */
export function traduireMessage(message: string): string {
  // « each value in <p> must … » : règle appliquée à chaque élément d'une liste.
  const chaque = /^each value in (\S+) (.*)$/.exec(message);
  if (chaque) {
    const traduit = traduireMessage(`${chaque[1]} ${chaque[2]}`);
    return traduit.replace(/^Le champ « (\S+) »/, 'Chaque valeur du champ « $1 »');
  }
  for (const [motif, rendu] of REGLES_CHAMP) {
    const m = motif.exec(message);
    if (m) return rendu(m[1], ...m.slice(2));
  }
  for (const [motif, rendu] of REGLES_GENERALES) {
    const m = motif.exec(message);
    if (m) return rendu(...m.slice(1));
  }
  return message;
}

/**
 * Applique {@link traduireMessage} au corps d'une HttpException (chaîne, ou objet
 * dont `message` est une chaîne ou une liste de chaînes).
 */
export function traduireCorps(corps: string | object): string | object {
  if (typeof corps === 'string') return traduireMessage(corps);
  const message = (corps as { message?: unknown }).message;
  if (typeof message === 'string') return { ...corps, message: traduireMessage(message) };
  if (Array.isArray(message)) {
    return {
      ...corps,
      // Deux règles peuvent produire le même message pour un champ (U7) : une seule fois.
      message: [...new Set(message.map((m) => (typeof m === 'string' ? traduireMessage(m) : m)))],
    };
  }
  return corps;
}
