import {
  Controller,
  Get,
  Header,
  Query,
  StreamableFile,
} from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import { RequiertPermissions } from '../securite/authorization/require-permissions.decorator.js';
import {
  JournalPageDto,
  JournalQueryDto,
  PeriodeJournalQueryDto,
} from './dtos/journal.dto.js';
import { JournalService } from './journal.service.js';
import { JournalPdfService } from './services/journal-pdf.service.js';

/** Consultation et export du journal des actions ; exige `journal.lire`. */
@ApiTags('Journal des actions')
@Controller('journal')
@RequiertPermissions('journal.lire')
export class JournalController {
  constructor(
    private readonly journal: JournalService,
    private readonly pdf: JournalPdfService,
  ) {}

  /** Renvoie une page du journal entre deux mois inclus, une action métier par transaction. */
  @Get()
  @ApiOperation({
    summary: 'Consulter le journal des actions entre deux mois (inclus)',
  })
  @ApiOkResponse({ type: JournalPageDto })
  lister(@Query() query: JournalQueryDto): Promise<JournalPageDto> {
    return this.journal.lister(query.du, query.au, query.page, query.taille);
  }

  /** Exporte en PDF toutes les actions entre deux mois inclus. */
  @Get('pdf')
  @ApiOperation({
    summary: 'Exporter en PDF le journal des actions entre deux mois (inclus)',
  })
  @ApiProduces('application/pdf')
  @ApiOkResponse({ schema: { type: 'string', format: 'binary' } })
  @Header('Content-Type', 'application/pdf')
  async exporter(@Query() query: PeriodeJournalQueryDto): Promise<StreamableFile> {
    const { periode, actions } = await this.journal.exporter(query.du, query.au);
    const pdf = await this.pdf.generer(periode, actions);
    return new StreamableFile(pdf, {
      type: 'application/pdf',
      disposition: `attachment; filename="journal_${query.du}_${query.au}.pdf"`,
    });
  }
}
