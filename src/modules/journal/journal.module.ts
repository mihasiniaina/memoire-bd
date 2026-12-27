import { Module } from '@nestjs/common';
import { PrismaModule } from '../../infrastructure/prisma/prisma.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { JournalController } from './journal.controller.js';
import { JournalService } from './journal.service.js';
import { JournalPdfService } from './services/journal-pdf.service.js';

/** Consultation et export du journal des actions (lecture seule). */
@Module({
  imports: [PrismaModule, AuthModule],
  controllers: [JournalController],
  providers: [JournalService, JournalPdfService],
  exports: [JournalService],
})
export class JournalModule {}
