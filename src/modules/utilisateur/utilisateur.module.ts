import { Module } from '@nestjs/common';
import { PrismaModule } from '../../infrastructure/prisma/prisma.module.js';
import { StorageModule } from '../../infrastructure/storage/storage.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { SecuriteModule } from '../securite/securite.module.js';
import { SuperAdminService } from './super-admin.service.js';
import { UtilisateurController } from './utilisateur.controller.js';
import { UtilisateurService } from './utilisateur.service.js';

@Module({
  imports: [PrismaModule, StorageModule, AuthModule, SecuriteModule],
  controllers: [UtilisateurController],
  providers: [UtilisateurService, SuperAdminService],
  exports: [UtilisateurService],
})
export class UtilisateurModule {}
