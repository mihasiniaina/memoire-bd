/** Fichiers qu'une carte de confirmation peut demander. Le contenu fait foi : ni le nom, ni le type annoncé. */
export const TYPES_FICHIER = ['pdf', 'image'] as const;
export type TypeFichier = (typeof TYPES_FICHIER)[number];

export const MANQUE_FICHIER: Record<TypeFichier, string> = {
  pdf: 'Choisissez le PDF pour confirmer.',
  image: 'Choisissez l’image pour confirmer.',
};
export const FAUX_FICHIER: Record<TypeFichier, string> = {
  pdf: 'Ce fichier n’est pas un PDF. Choisissez un autre fichier.',
  image: 'Ce fichier n’est pas une image PNG, JPEG ou WebP. Choisissez un autre fichier.',
};

/** Type MIME d'après les premiers octets ; `undefined` si le contenu n'est pas du type attendu. */
export function lireType(contenu: Buffer, attendu: TypeFichier): string | undefined {
  const debut = contenu.subarray(0, 12).toString('latin1');
  if (attendu === 'pdf') return debut.startsWith('%PDF-') ? 'application/pdf' : undefined;
  if (debut.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png';
  if (debut.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  return debut.startsWith('RIFF') && debut.endsWith('WEBP') ? 'image/webp' : undefined;
}
