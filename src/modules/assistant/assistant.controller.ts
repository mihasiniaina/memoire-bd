import { Body, Controller, Delete, Get, HttpCode, Logger, Param, ParseUUIDPipe, Patch, Post, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { ApiBody, ApiConsumes, ApiOkResponse, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { STORAGE_SETTINGS } from '../../common/settings/storage.settings.js';
import type { AuthContext } from '../auth/auth.types.js';
import { AuthCourante } from '../auth/decorators/auth-courante.decorator.js';
import { SansNotification } from '../notification/notifier.decorator.js';
import { RequiertPermissions } from '../securite/authorization/require-permissions.decorator.js';
import { PERMISSIONS } from '../securite/permissions/permission-codes.js';
import {
  ActionAssistantDto, AppelElementDto, CapaciteDto, ControleComplementDto, ConversationDto, ConversationResumeDto, DonneesElementDto,
  ElementDto, ModifierConversationDto, PageConversationsDto, PropositionDto, QuestionDto, RechercheConversationsDto,
  RefusComplementDto, ReponseComplementDto,
} from './dtos/assistant.dto.js';
import { ERREURS, ErreurAssistant } from './domain/erreurs.js';
import { ActionsService } from './services/actions.service.js';
import { ElementsService } from './services/elements.service.js';
import { ConversationService, type DemandeComplete, type Evenement } from './services/conversation.service.js';

/** Assistant : chacun ne voit que ses propres conversations. */
@ApiTags('Assistant')
@Controller('assistant')
@RequiertPermissions(PERMISSIONS.assistant.utiliser)
export class AssistantController {
  private readonly logger = new Logger(AssistantController.name);

  constructor(
    private readonly conversations: ConversationService,
    private readonly actions: ActionsService,
    private readonly elements: ElementsService,
  ) {}

  /** Répond au fil de l'eau, en `text/event-stream` : une ligne `data:` par événement. */
  @Post('messages')
  @HttpCode(200)
  @SansNotification()
  @ApiOperation({ summary: 'Poser une question à l’assistant' })
  @ApiProduces('text/event-stream')
  @ApiOkResponse({ schema: { type: 'string' } })
  demander(
    @Body() { question, conversationId, elementId }: QuestionDto,
    @AuthCourante() { utilisateur }: AuthContext,
    @Res() reponse: Response,
  ): Promise<void> {
    return this.diffuser(utilisateur, reponse, async () => ({
      id: await this.conversations.ouvrir(utilisateur, question, conversationId),
      elementOuvert: elementId,
    }));
  }

  /** Même flux que pour une question. Un champ refusé donne un 400 avec un message par champ. */
  @Post('complements')
  @HttpCode(200)
  @SansNotification()
  @ApiOperation({ summary: 'Compléter une demande avec les choix faits à l’écran' })
  @ApiProduces('text/event-stream')
  @ApiOkResponse({ schema: { type: 'string' } })
  completer(
    @Body() { conversationId, outil, valeurs, remplace }: ReponseComplementDto,
    @AuthCourante() { utilisateur }: AuthContext,
    @Res() reponse: Response,
  ): Promise<void> {
    return this.diffuser(utilisateur, reponse, () => this.conversations.completer(utilisateur, conversationId, outil, valeurs, remplace));
  }

  /** Entre deux groupes de champs. Rien n'est gardé ni envoyé au modèle. */
  @Post('complements/controle')
  @HttpCode(200)
  @SansNotification()
  @ApiOperation({ summary: 'Contrôler les choix d’un groupe de champs' })
  @ApiOkResponse({ type: RefusComplementDto })
  controler(@Body() { outil, valeurs }: ControleComplementDto, @AuthCourante() { utilisateur }: AuthContext): Promise<RefusComplementDto> {
    return this.conversations.controler(utilisateur, outil, valeurs);
  }

  private async diffuser(
    utilisateur: AuthContext['utilisateur'],
    reponse: Response,
    ouvrir: () => Promise<{ id: string; elementOuvert?: string; complete?: DemandeComplete }>,
  ): Promise<void> {
    // Écouté dès maintenant : la page peut se fermer pendant l'enregistrement de la question.
    const interruption = new AbortController();
    reponse.on('close', () => interruption.abort());
    // Une erreur ici (conversation inconnue ou occupée) garde la réponse JSON habituelle.
    const { id, ...options } = await ouvrir();

    reponse.set({
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
    });
    reponse.flushHeaders();
    const emettre = (evenement: Evenement) => reponse.write(`data: ${JSON.stringify(evenement)}\n\n`);
    try {
      emettre({ type: 'conversation', id });
      await this.conversations.repondre(utilisateur, id, emettre, interruption.signal, options);
    } catch (erreur) {
      if (!interruption.signal.aborted) {
        const connue = erreur instanceof ErreurAssistant;
        if (!connue) this.logger.error('Réponse échouée', erreur instanceof Error ? erreur.stack : undefined);
        const code = connue ? erreur.code : 'INTERNE';
        emettre({ type: 'erreur', code, ...ERREURS[code] });
      }
    }
    if (!interruption.signal.aborted) emettre({ type: 'fin' });
    reponse.end();
  }

  /** Fonctions de l'assistant, avec le nom des droits qui manquent. */
  @Get('capacites')
  @ApiOperation({ summary: 'Ce que l’assistant peut faire pour cet utilisateur' })
  @ApiOkResponse({ type: [CapaciteDto] })
  capacites(@AuthCourante() { utilisateur }: AuthContext): CapaciteDto[] {
    return this.conversations.capacites(utilisateur);
  }

  /** POST pour garder les noms cherchés hors de l'adresse. */
  @Post('conversations/recherche')
  @HttpCode(200)
  @SansNotification()
  @ApiOperation({ summary: 'Lister ou chercher ses conversations' })
  @ApiOkResponse({ type: PageConversationsDto })
  lister(
    @Body() { texte, page }: RechercheConversationsDto,
    @AuthCourante() { utilisateur }: AuthContext,
  ): Promise<PageConversationsDto> {
    return this.conversations.lister(utilisateur, texte, page);
  }

  @Patch('conversations/:id')
  @SansNotification()
  @ApiOperation({ summary: 'Renommer ou épingler une de ses conversations' })
  @ApiOkResponse({ type: ConversationResumeDto })
  modifier(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() changement: ModifierConversationDto,
    @AuthCourante() { utilisateur }: AuthContext,
  ): Promise<ConversationResumeDto> {
    return this.conversations.modifier(utilisateur, id, changement);
  }

  @Get('conversations/:id')
  @ApiOperation({ summary: 'Relire une de ses conversations' })
  @ApiOkResponse({ type: ConversationDto })
  lire(
    @Param('id', ParseUUIDPipe) id: string,
    @AuthCourante() { utilisateur }: AuthContext,
  ): Promise<ConversationDto> {
    return this.conversations.lire(utilisateur, id);
  }

  @Delete('conversations/:id')
  @HttpCode(204)
  @SansNotification()
  @ApiOperation({ summary: 'Supprimer une de ses conversations' })
  supprimer(
    @Param('id', ParseUUIDPipe) id: string,
    @AuthCourante() { utilisateur }: AuthContext,
  ): Promise<void> {
    return this.conversations.supprimer(utilisateur, id);
  }

  @Get('elements/:id')
  @ApiOperation({ summary: 'Ouvrir un élément interactif créé par l’assistant' })
  @ApiOkResponse({ type: ElementDto })
  lireElement(
    @Param('id', ParseUUIDPipe) id: string,
    @AuthCourante() { utilisateur }: AuthContext,
  ): Promise<ElementDto> {
    return this.elements.lire(id, utilisateur);
  }

  /** `assistant.lire` d'un élément. POST pour garder les noms hors de l'adresse. */
  @Post('lectures')
  @HttpCode(200)
  @SansNotification()
  @ApiOperation({ summary: 'Données demandées par un élément interactif' })
  @ApiOkResponse({ type: DonneesElementDto })
  async donnees(
    @Body() { outil, arguments: bruts }: AppelElementDto,
    @AuthCourante() { utilisateur }: AuthContext,
  ): Promise<DonneesElementDto> {
    return { resultat: await this.elements.donnees(outil, bruts, utilisateur) };
  }

  /** `assistant.preparer` d'un élément : rien n'est fait avant la confirmation. */
  @Post('conversations/:id/propositions')
  @HttpCode(200)
  @SansNotification()
  @ApiOperation({ summary: 'Préparer une action demandée par un élément interactif' })
  @ApiOkResponse({ type: PropositionDto })
  preparer(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { outil, arguments: bruts }: AppelElementDto,
    @AuthCourante() { utilisateur }: AuthContext,
  ): Promise<PropositionDto> {
    return this.conversations.preparer(utilisateur, id, outil, bruts);
  }

  /** Les notifications viennent du cas d'usage exécuté, pas de cette route. Le fichier éventuel va au stockage, jamais au modèle. */
  @Post('actions/:id/confirmation')
  @HttpCode(200)
  @SansNotification()
  @ApiOperation({ summary: 'Confirmer et exécuter une action proposée' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({ required: false, schema: { type: 'object', properties: { fichier: { type: 'string', format: 'binary' } } } })
  @UseInterceptors(FileInterceptor('fichier', { storage: memoryStorage(), limits: { fileSize: STORAGE_SETTINGS.maxPdfSize } }))
  @ApiOkResponse({ type: ActionAssistantDto })
  confirmer(
    @Param('id', ParseUUIDPipe) id: string,
    @AuthCourante() { utilisateur }: AuthContext,
    @UploadedFile() fichier?: Express.Multer.File,
  ): Promise<ActionAssistantDto> {
    return this.actions.confirmer(id, utilisateur, fichier);
  }

  @Post('actions/:id/annulation')
  @HttpCode(200)
  @SansNotification()
  @ApiOperation({ summary: 'Annuler une action proposée' })
  @ApiOkResponse({ type: ActionAssistantDto })
  annuler(
    @Param('id', ParseUUIDPipe) id: string,
    @AuthCourante() { utilisateur }: AuthContext,
  ): Promise<ActionAssistantDto> {
    return this.actions.annuler(id, utilisateur);
  }
}
