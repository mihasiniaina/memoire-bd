import { BadRequestException } from '@nestjs/common';

/** Message affiché quand une image n'est pas dans un format accepté (F3). */
export const FORMAT_IMAGE_REFUSE = 'Format non accepté : JPEG, PNG ou WEBP.';

/** Type MIME d'image non pris en charge (HTTP 400). */
export class UnsupportedImageTypeException extends BadRequestException {
  constructor(_mimetype?: string) {
    super(FORMAT_IMAGE_REFUSE);
  }
}
