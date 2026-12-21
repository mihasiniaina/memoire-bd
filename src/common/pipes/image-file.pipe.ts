import {
  FileTypeValidator,
  MaxFileSizeValidator,
  ParseFilePipe,
} from '@nestjs/common';
import {
  IMAGE_MIME_REGEX,
  STORAGE_SETTINGS,
} from '../settings/storage.settings.js';

/** Pipe de validation d'une image obligatoire (taille maximale et type MIME autorisé). */
export const createImageFilePipe = () =>
  new ParseFilePipe({
    fileIsRequired: true,
    validators: [
      new MaxFileSizeValidator({ maxSize: STORAGE_SETTINGS.maxImageSize }),
      new FileTypeValidator({ fileType: IMAGE_MIME_REGEX }),
    ],
  });

/** Comme {@link createImageFilePipe}, mais l'image est facultative. */
export const createOptionalImageFilePipe = () =>
  new ParseFilePipe({
    fileIsRequired: false,
    validators: [
      new MaxFileSizeValidator({ maxSize: STORAGE_SETTINGS.maxImageSize }),
      new FileTypeValidator({ fileType: IMAGE_MIME_REGEX }),
    ],
  });
