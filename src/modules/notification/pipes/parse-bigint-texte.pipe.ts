import { BadRequestException, Injectable, type PipeTransform } from '@nestjs/common';

/** Valide un identifiant BIGINT transmis en texte et le renvoie tel quel. */
@Injectable()
export class ParseBigIntTextePipe implements PipeTransform<string, string> {
  /**
   * Vérifie que la valeur tient dans un BIGINT positif.
   *
   * @throws BadRequestException si l'identifiant est invalide.
   */
  transform(valeur: string): string {
    if (!/^\d{1,19}$/.test(valeur) || BigInt(valeur) > 9223372036854775807n) {
      throw new BadRequestException('Identifiant de notification invalide.');
    }
    return valeur;
  }
}
