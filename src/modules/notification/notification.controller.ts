import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { ParseBigIntTextePipe } from './pipes/parse-bigint-texte.pipe.js';
import type { AuthContext } from '../auth/auth.types.js';
import { AuthCourante } from '../auth/decorators/auth-courante.decorator.js';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard.js';
import {
  CompteurNotificationsDto,
  LectureOuverturePanneauDto,
  ListeNotificationsQueryDto,
  PageNotificationsDto,
  ResultatLectureDto,
} from './dtos/notification.dto.js';
import { NotificationLectureService } from './notification-lecture.service.js';
import { SansNotification } from './notifier.decorator.js';

/** Notifications de l'utilisateur connecté : historique, compteur, lecture. */
@ApiTags('notifications')
@Controller('notifications')
@UseGuards(SessionAuthGuard)
export class NotificationController {
  constructor(private readonly lecture: NotificationLectureService) {}

  @Get()
  @ApiOperation({ summary: 'Lister mes notifications (pagination par curseur)' })
  @ApiOkResponse({ type: PageNotificationsDto })
  lister(
    @AuthCourante() auth: AuthContext,
    @Query() query: ListeNotificationsQueryDto,
  ): Promise<PageNotificationsDto> {
    return this.lecture.lister(auth.utilisateur.id, query);
  }

  @Get('compteur')
  @ApiOperation({ summary: 'Compter mes notifications non lues' })
  @ApiOkResponse({ type: CompteurNotificationsDto })
  async compteur(@AuthCourante() auth: AuthContext): Promise<CompteurNotificationsDto> {
    return { nonLues: await this.lecture.compterNonLues(auth.utilisateur.id) };
  }

  @Patch('lues-a-l-ouverture')
  @SansNotification()
  @ApiOperation({
    summary: 'Marquer lues les notifications non cliquables affichées à l’ouverture du panneau',
  })
  @ApiOkResponse({ type: ResultatLectureDto })
  async lireALOuverture(
    @AuthCourante() auth: AuthContext,
    @Body() dto: LectureOuverturePanneauDto,
  ): Promise<ResultatLectureDto> {
    return {
      marquees: await this.lecture.marquerNonCliquablesAffichees(auth.utilisateur.id, dto.ids),
    };
  }

  @Patch(':id/lue')
  @SansNotification()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Marquer une notification comme lue (clic)' })
  @ApiParam({ name: 'id', type: String })
  @ApiNoContentResponse({ description: 'Notification lue.' })
  @ApiNotFoundResponse({ description: 'Notification absente ou destinée à un autre utilisateur.' })
  async marquerLue(
    @AuthCourante() auth: AuthContext,
    @Param('id', ParseBigIntTextePipe) id: string,
  ): Promise<void> {
    await this.lecture.marquerLue(auth.utilisateur.id, id);
  }
}
