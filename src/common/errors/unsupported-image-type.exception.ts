import { BadRequestException } from '@nestjs/common';

/** Type MIME d'image non pris en charge (HTTP 400). */
export class UnsupportedImageTypeException extends BadRequestException {
  constructor(mimetype: string) {
    super(`Unsupported image type: ${mimetype}`);
  }
}
