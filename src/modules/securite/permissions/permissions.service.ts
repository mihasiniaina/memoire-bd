import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { PermissionResponseDto } from '../dtos/securite.dto.js';

@Injectable()
export class PermissionsService {
  constructor(private readonly prisma: PrismaService) {}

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
