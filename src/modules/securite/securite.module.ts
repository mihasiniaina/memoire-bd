import { Module } from '@nestjs/common';
import { PrismaModule } from '../../infrastructure/prisma/prisma.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { GroupesController } from './groupes/groupes.controller.js';
import { GroupesService } from './groupes/groupes.service.js';
import { InvitationsController } from './invitations/invitations.controller.js';
import { InvitationsService } from './invitations/invitations.service.js';
import { PermissionsController } from './permissions/permissions.controller.js';
import { PermissionsService } from './permissions/permissions.service.js';
import { RolesController } from './roles/roles.controller.js';
import { RolesService } from './roles/roles.service.js';

@Module({
  imports: [PrismaModule, AuthModule],
  controllers: [
    RolesController,
    PermissionsController,
    GroupesController,
    InvitationsController,
  ],
  providers: [
    RolesService,
    PermissionsService,
    GroupesService,
    InvitationsService,
  ],
  exports: [RolesService, PermissionsService, GroupesService, InvitationsService],
})
export class SecuriteModule {}
