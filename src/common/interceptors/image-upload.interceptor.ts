import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { STORAGE_SETTINGS } from '../settings/storage.settings.js';

/**
 * Intercepteur d'upload d'une image en mémoire, limité à la taille maximale configurée.
 *
 * @param fieldName - Nom du champ multipart contenant le fichier.
 */
export const ImageUploadInterceptor = (fieldName = 'image') =>
  FileInterceptor(fieldName, {
    storage: memoryStorage(),
    limits: { fileSize: STORAGE_SETTINGS.maxImageSize },
  });
