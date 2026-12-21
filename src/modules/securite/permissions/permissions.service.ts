import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { PermissionResponseDto } from '../dtos/securite.dto.js';

/** Lecture du catalogue de permissions. */
@Injectable()
export class PermissionsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Liste les permissions triées par module puis par code. */
  async lister(): Promise<PermissionResponseDto[]> {
    return this.prisma.permission.findMany({
      select: {
        id: true,
        code: true,
        nom: true,
        description: true,
        module: true,
      },
      orderBy: [{ module: 'asc' }, { code: 'asc' }],
    });
  }
}
