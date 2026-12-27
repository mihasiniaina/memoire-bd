import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  StreamableFile,
} from '@nestjs/common';
import { ReadAttestationUseCase } from './use-cases/attestation.read.js';
import { ReviewAttestationUseCase } from './use-cases/attestation.review.js';
import { UseAttestationUseCase } from './use-cases/attestation.use.js';
import { SaveAttestationUseCase } from './use-cases/attestation.save.js';
import { UpdateAttestationUseCase } from './use-cases/attestation.update.js';
import { CreateAttestationDto } from './dtos/create-attestation.dto.js';
import { MotifRefusResponseDto } from './dtos/motif-refus-response.dto.js';
import { RejectAttestationDto } from './dtos/reject-attestation.dto.js';
import { UseAttestationDto } from './dtos/use-attestation.dto.js';
import { UpdatePartialAttestationDto } from './dtos/update-attestation.dto.js';
import { PreviewAttestation } from './use-cases/attestation.preview.js';
import { DownloadAttestationUseCase } from './use-cases/attestation.download.js';
import {
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiProduces,
} from '@nestjs/swagger';
import {
  AttestationResponseDto,
  versAttestationResponse,
} from './dtos/attestation-response.dto.js';
import { ActionMetier } from '../../infrastructure/journalisation/action-metier.decorator.js';
import { Notifier, SansNotification } from '../notification/notifier.decorator.js';
import { RequiertPermissions } from '../securite/authorization/require-permissions.decorator.js';
import { PERMISSIONS } from '../securite/permissions/permission-codes.js';
import { ApiIfMatch, VersionAttendue, VersionObligatoire } from '../../common/concurrence/version.js';

/** Attestations de prise en charge : demande, modification, validation, aperçu et PDF. */
@Controller('attestations')
@RequiertPermissions(PERMISSIONS.attestations.lire)
export class AttestationController {
  constructor(
    private readonly attestationReadUseCase: ReadAttestationUseCase,
    private readonly attestationReviewUseCase: ReviewAttestationUseCase,
    private readonly attestationUseUseCase: UseAttestationUseCase,
    private readonly attestationSaveUseCase: SaveAttestationUseCase,
    private readonly attestationUpdateUseCase: UpdateAttestationUseCase,
    private readonly attestationPreviewUseCase: PreviewAttestation,
    private readonly attestationDownloadUseCase: DownloadAttestationUseCase,
  ) {}

  /** Crée une attestation et génère son PDF. */
  @Post()
  @RequiertPermissions(PERMISSIONS.attestations.creer)
  @Notifier('ATTESTATION_DEMANDEE')
  @ActionMetier('Création d’une attestation de prise en charge')
  @HttpCode(HttpStatus.CREATED)
  @ApiCreatedResponse({ type: AttestationResponseDto, description: 'Attestation créée.' })
  async create(@Body() dto: CreateAttestationDto): Promise<AttestationResponseDto> {
    // D6 : renvoyer la PEC créée, pour que le client n'ait pas à recharger la liste.
    const id = await this.attestationSaveUseCase.execute(dto);
    return versAttestationResponse(await this.attestationReadUseCase.findById(id));
  }

  /** Modifie une attestation et régénère son PDF. */
  @Patch(':id')
  @RequiertPermissions(PERMISSIONS.attestations.modifier)
  @Notifier('ATTESTATION_MODIFIEE')
  @ActionMetier('Modification d’une attestation de prise en charge')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'Attestation mise à jour.' })
  @ApiIfMatch()
  async update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdatePartialAttestationDto,
    @VersionAttendue() version?: Date,
  ) {
    await this.attestationUpdateUseCase.execute(id, dto, version);
  }

  /** Valide une attestation et prévient son demandeur. */
  @Patch(':id/approval')
  @RequiertPermissions(PERMISSIONS.attestations.approuver)
  @Notifier('ATTESTATION_VALIDEE')
  @ActionMetier('Validation d’une attestation de prise en charge')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({
    type: AttestationResponseDto,
    description: 'Attestation approuvée.',
  })
  @ApiIfMatch({ obligatoire: true })
  async approve(
    @Param('id', ParseIntPipe) id: number,
    @VersionObligatoire() version: Date,
  ): Promise<AttestationResponseDto> {
    return versAttestationResponse(await this.attestationReviewUseCase.approve(id, version));
  }

  /** Refuse une attestation avec un motif, supprime son PDF et prévient son demandeur. */
  @Patch(':id/rejection')
  @RequiertPermissions(PERMISSIONS.attestations.rejeter)
  @Notifier('ATTESTATION_REFUSEE')
  @ActionMetier('Refus d’une attestation de prise en charge')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({
    type: AttestationResponseDto,
    description: 'Attestation rejetée.',
  })
  @ApiIfMatch({ obligatoire: true })
  async reject(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: RejectAttestationDto,
    @VersionObligatoire() version: Date,
  ): Promise<AttestationResponseDto> {
    return versAttestationResponse(
      await this.attestationReviewUseCase.reject(id, dto.motif, dto.explication, version),
    );
  }

  /** Enregistre l'utilisation simulée d'une attestation validée. Personne n'est prévenu. */
  @Patch(':id/utilisation')
  @RequiertPermissions(PERMISSIONS.attestations.simuler)
  @SansNotification()
  @ActionMetier('Utilisation simulée d’une attestation de prise en charge')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: AttestationResponseDto, description: 'Utilisation enregistrée.' })
  @ApiConflictResponse({ description: 'L’attestation n’est pas validée, ou est déjà utilisée.' })
  async utiliser(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UseAttestationDto,
  ): Promise<AttestationResponseDto> {
    return versAttestationResponse(await this.attestationUseUseCase.execute(id, dto.dateUtilisation));
  }

  /** Liste les motifs de refus déjà saisis, les plus utilisés d'abord. */
  @Get('motifs-refus')
  @RequiertPermissions(PERMISSIONS.attestations.rejeter)
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: MotifRefusResponseDto, isArray: true })
  async listerMotifsRefus(): Promise<MotifRefusResponseDto[]> {
    return this.attestationReadUseCase.listerMotifsRefus();
  }

  /** Liste les attestations, les plus récentes d'abord. */
  @Get('/')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: AttestationResponseDto, isArray: true })
  async findAll(): Promise<AttestationResponseDto[]> {
    return (await this.attestationReadUseCase.findAll()).map(versAttestationResponse);
  }

  /** Liste les attestations d'un bénéficiaire. */
  @Get('beneficiaries/:idp')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: AttestationResponseDto, isArray: true })
  async findByBeneficiary(
    @Param('idp') idp: string,
  ): Promise<AttestationResponseDto[]> {
    return (await this.attestationReadUseCase.findByBeneficiaryIdp(idp)).map(versAttestationResponse);
  }

  /** Renvoie la première page du PDF de l'attestation en image PNG. */
  @Get(':id/preview')
  @HttpCode(HttpStatus.OK)
  @ApiProduces('image/png')
  @ApiOkResponse({
    description: 'Aperçu de l’attestation au format PNG.',
    schema: { type: 'string', format: 'binary' },
  })
  async preview(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<StreamableFile> {
    const image = await this.attestationPreviewUseCase.execute(id);
    return new StreamableFile(image, {
      type: 'image/png',
      disposition: `inline; filename="attestation-${id}.png"`,
    });
  }

  /**
   * Télécharge le PDF d'une attestation validée, nommé d'après sa référence.
   *
   * @throws ConflictException si l'attestation n'est pas validée.
   */
  @Get(':id/pdf')
  @HttpCode(HttpStatus.OK)
  @ApiProduces('application/pdf')
  @ApiOkResponse({
    description: 'PDF de l’attestation validée, à télécharger ou imprimer.',
    schema: { type: 'string', format: 'binary' },
  })
  @ApiConflictResponse({
    description: 'L’attestation n’est pas validée.',
  })
  async pdf(@Param('id', ParseIntPipe) id: number): Promise<StreamableFile> {
    const { pdf, reference } =
      await this.attestationDownloadUseCase.execute(id);
    return new StreamableFile(pdf, {
      type: 'application/pdf',
      disposition: `attachment; filename="attestation-${reference}.pdf"`,
    });
  }
}
