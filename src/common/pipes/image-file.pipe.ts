import {
  BadRequestException,
  FileTypeValidator,
  MaxFileSizeValidator,
  ParseFilePipe,
} from '@nestjs/common';
import { FORMAT_IMAGE_REFUSE } from '../errors/unsupported-image-type.exception.js';
import {
  IMAGE_MIME_REGEX,
  STORAGE_SETTINGS,
} from '../settings/storage.settings.js';

/** Taille en Mo, arrondie pour l'affichage (« 2 Mo », « 1,5 Mo »). */
function enMo(octets: number): string {
  return `${(octets / (1024 * 1024)).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Mo`;
}

/**
 * Remplace les messages techniques de Nest (« Validation failed (current file type is
 * image/png, expected type is /^(image\/jpeg|…)$/) ») par un message lisible (F3).
 * Le type est vérifié sur le contenu : un faux PNG reçoit le même message.
 */
export function messageImageRefusee(erreur: string): string {
  if (/file size/i.test(erreur)) {
    return `Image trop volumineuse : ${enMo(STORAGE_SETTINGS.maxImageSize)} maximum.`;
  }
  if (/file type/i.test(erreur)) return FORMAT_IMAGE_REFUSE;
  if (/required/i.test(erreur)) return 'L’image est obligatoire.';
  return 'Image refusée.';
}

const options = (fileIsRequired: boolean) => ({
  fileIsRequired,
  validators: [
    new MaxFileSizeValidator({ maxSize: STORAGE_SETTINGS.maxImageSize }),
    new FileTypeValidator({ fileType: IMAGE_MIME_REGEX }),
  ],
  exceptionFactory: (erreur: string) =>
    new BadRequestException(messageImageRefusee(erreur)),
});

/** Pipe de validation d'une image obligatoire (taille maximale et type MIME autorisé). */
export const createImageFilePipe = () => new ParseFilePipe(options(true));

/** Comme {@link createImageFilePipe}, mais l'image est facultative. */
export const createOptionalImageFilePipe = () => new ParseFilePipe(options(false));
