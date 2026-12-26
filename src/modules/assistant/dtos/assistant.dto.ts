import { ApiProperty, ApiPropertyOptional, type ApiPropertyOptions } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean, IsInt, IsNotEmpty, IsObject, IsString, IsUUID, IsOptional, MaxLength, Min, ValidateIf,
} from 'class-validator';
import { StatutActionAssistant } from '../../../generated/prisma/enums.js';
import { CodeFamille } from '../../beneficiary/types/idp.types.js';
import { TYPES_CHAMP, type TypeChamp, type Valeurs } from '../domain/complement.js';
import { TYPES_FICHIER, type TypeFichier } from '../domain/fichier.js';
import type { CarteActuelle } from '../domain/outil.js';
import { TYPES_DOCUMENT, type DocumentAffiche } from '../domain/document.js';
import { ETATS, type EtatAffiche } from '../domain/etat-affiche.js';

/** Valeurs données par champ ; un champ « liste » en a plusieurs. */
const VALEURS: ApiPropertyOptions = {
  type: 'object',
  additionalProperties: { oneOf: [{ type: 'string' }, { type: 'number' }, { type: 'array', items: { type: 'string' } }] },
};

export class QuestionDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Absent : nouvelle conversation.' })
  @IsOptional()
  @IsUUID()
  conversationId?: string;

  @ApiProperty({ maxLength: 2000 })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  question!: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Élément ouvert à l’écran.' })
  @IsOptional()
  @IsUUID()
  elementId?: string;
}

export class LignePropositionDto {
  @ApiProperty()
  champ!: string;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'Absent pour une création.' })
  avant?: string | null;

  @ApiProperty({ type: String, nullable: true })
  apres!: string | null;
}

export class OptionChampDto {
  @ApiProperty()
  valeur!: string;

  @ApiProperty()
  libelle!: string;

  @ApiPropertyOptional({ description: 'Valeur du champ `depend` avec laquelle cette option est possible.' })
  pour?: string;
}

export class ChampAfficheDto {
  @ApiProperty({ enum: TYPES_CHAMP })
  type!: TypeChamp;

  @ApiProperty({ description: 'Nom du paramètre ; une période remplit « du » et « au ».' })
  nom!: string;

  @ApiProperty()
  libelle!: string;

  @ApiProperty()
  question!: string;

  @ApiProperty()
  obligatoire!: boolean;

  @ApiPropertyOptional({ type: [OptionChampDto] })
  options?: OptionChampDto[];

  @ApiPropertyOptional({ description: 'Champ dont dépendent les options.' })
  depend?: string;

  @ApiPropertyOptional({ type: [String], description: 'Valeurs de `depend` avec lesquelles ce champ a un sens ; absent : toutes.' })
  pour?: readonly string[];

  @ApiPropertyOptional({ enum: Object.values(CodeFamille), description: 'Lien de famille accepté pour une personne ; absent : tous.' })
  parmi?: CodeFamille;

  @ApiPropertyOptional({ description: 'Précision affichée sous le champ.' })
  aide?: string;

  @ApiPropertyOptional({ description: 'Premier jour permis, AAAA-MM-JJ.' })
  min?: string;

  @ApiPropertyOptional({ description: 'Dernier jour permis, AAAA-MM-JJ.' })
  max?: string;

  @ApiPropertyOptional({ description: 'Longueur maximale d’un texte.' })
  longueur?: number;

  @ApiPropertyOptional({ description: 'Texte sur plusieurs lignes.' })
  long?: boolean;

  @ApiPropertyOptional({ description: 'Une réponse vide efface la valeur.' })
  vidable?: boolean;

  @ApiPropertyOptional({ type: [String], description: 'Réponses déjà données, à reprendre.' })
  suggestions?: string[];

  @ApiPropertyOptional({ enum: ETATS, isArray: true, description: 'États acceptés d’une attestation ; absent : tous.' })
  etats?: readonly EtatAffiche[];

  @ApiPropertyOptional({ description: 'Champs demandés ensemble ; les groupes se suivent.' })
  groupe?: string;

  @ApiPropertyOptional({ description: 'Vrai si un nom absent d’une liste peut y être ajouté.' })
  ajout?: boolean;

  @ApiPropertyOptional({ type: [String], description: 'Éléments cochés au départ d’une liste à modifier.' })
  coches?: string[];
}

/** Demande à compléter, ou complétée quand `demandes` est vide. */
export class ComplementDto {
  @ApiProperty()
  outil!: string;

  @ApiProperty()
  titre!: string;

  @ApiPropertyOptional({ enum: ['consultation', 'action'], description: 'Absent : consultation.' })
  genre?: 'consultation' | 'action';

  @ApiProperty({ type: [ChampAfficheDto] })
  champs!: ChampAfficheDto[];

  @ApiProperty({ type: [String], description: 'Champs à demander.' })
  demandes!: string[];

  @ApiProperty(VALEURS)
  valeurs!: Valeurs;

  @ApiProperty({ type: 'object', additionalProperties: { type: 'string' }, description: 'Texte de chaque champ connu.' })
  libelles!: Record<string, string>;

  @ApiProperty({ type: 'object', additionalProperties: { type: 'string' }, description: 'Nom à chercher par champ.' })
  recherches!: Record<string, string>;

  @ApiPropertyOptional({ type: 'object', additionalProperties: { type: 'string' }, description: 'Raison du refus par champ.' })
  erreurs?: Record<string, string>;

  @ApiPropertyOptional({
    type: 'object', additionalProperties: { type: 'string' },
    description: 'Valeur d’aujourd’hui des champs qu’on peut changer, vide si aucune. Un champ non choisi garde la sienne.',
  })
  actuels?: Record<string, string>;
}

/** Ce que l’écran affiche avec ses boutons : une attestation, un prestataire, un agent, ou le journal d’une période. */
export class DocumentAfficheDto {
  @ApiProperty({ enum: TYPES_DOCUMENT })
  type!: DocumentAffiche['type'];

  @ApiPropertyOptional()
  attestation?: number;

  @ApiPropertyOptional()
  prestataire?: number;

  @ApiPropertyOptional({ description: 'Matricule de l’agent.' })
  agent?: number;

  @ApiPropertyOptional()
  du?: string;

  @ApiPropertyOptional()
  au?: string;
}

/** Image déjà enregistrée, que l'action remplacera. */
export class CarteActuelleDto {
  @ApiProperty({ enum: ['agent', 'famille'] })
  type!: CarteActuelle['type'];

  @ApiProperty({ description: 'Matricule de l’agent, ou identifiant du membre de la famille.' })
  id!: number;
}

/** Fichier à joindre à la confirmation. */
export class FichierAttenduDto {
  @ApiProperty({ enum: TYPES_FICHIER })
  type!: TypeFichier;

  @ApiProperty()
  libelle!: string;

  @ApiProperty({ description: 'En octets.' })
  tailleMax!: number;
}

export class ActionAssistantDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  titre!: string;

  @ApiProperty({ type: [LignePropositionDto] })
  lignes!: LignePropositionDto[];

  @ApiProperty({ type: ComplementDto, description: 'Choix à rouvrir pour modifier la proposition.' })
  complement!: ComplementDto;

  @ApiPropertyOptional({ type: FichierAttenduDto })
  fichier?: FichierAttenduDto;

  @ApiPropertyOptional({ type: CarteActuelleDto })
  carteActuelle?: CarteActuelleDto;

  @ApiProperty({ enum: StatutActionAssistant, enumName: 'StatutActionAssistant' })
  statut!: StatutActionAssistant;

  @ApiProperty({ type: String, nullable: true, description: 'Résultat ou motif de l’échec.' })
  resultat!: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  expireLe!: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  creeLe!: Date;
}

/** Réponse à un élément interactif : une carte à confirmer, ou de quoi donner ce qui manque. */
export class PropositionDto {
  @ApiPropertyOptional({ type: ActionAssistantDto })
  action?: ActionAssistantDto;

  @ApiPropertyOptional({ type: ComplementDto })
  complement?: ComplementDto;
}

export class ElementResumeDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  titre!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  creeLe!: Date;
}

export class ElementDto extends ElementResumeDto {
  @ApiProperty({ description: 'HTML écrit par le modèle : à ouvrir seulement dans un cadre isolé.' })
  html!: string;
}

/** Appel venu d'un élément interactif. Les arguments sont vérifiés par l'outil. */
export class AppelElementDto {
  @ApiProperty()
  @IsString()
  @MaxLength(64)
  outil!: string;

  @ApiProperty({ type: 'object', additionalProperties: true })
  @IsObject()
  arguments!: Record<string, unknown>;
}

/** Choix faits à l'écran pour compléter une demande. */
export class ReponseComplementDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  conversationId!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(64)
  outil!: string;

  @ApiProperty(VALEURS)
  @IsObject()
  valeurs!: Valeurs;

  @ApiPropertyOptional({ format: 'uuid', description: 'Proposition que ces choix remplacent.' })
  @IsOptional()
  @IsUUID()
  remplace?: string;
}

/** Choix d’un groupe de champs, à contrôler avant de passer au suivant. */
export class ControleComplementDto {
  @ApiProperty()
  @IsString()
  @MaxLength(64)
  outil!: string;

  @ApiProperty(VALEURS)
  @IsObject()
  valeurs!: Valeurs;
}

export class RefusComplementDto {
  @ApiProperty({ type: 'object', additionalProperties: { type: 'string' }, description: 'Raison du refus par champ ; vide si tout convient.' })
  erreurs!: Record<string, string>;
}

export class DonneesElementDto {
  @ApiProperty({ type: 'object', additionalProperties: true })
  resultat!: unknown;
}

export class ConversationResumeDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  titre!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  activeLe!: Date;

  @ApiProperty()
  epinglee!: boolean;
}

/** Recherche dans le corps : un nom de personne ne doit pas passer dans l'adresse. */
export class RechercheConversationsDto {
  @ApiPropertyOptional({ maxLength: 120, description: 'Mots du titre, d’une question ou d’une réponse.' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  texte?: string;

  @ApiPropertyOptional({ minimum: 1, default: 1 })
  @IsOptional()
  @IsInt()
  @Min(1)
  page?: number;
}

export class PageConversationsDto {
  @ApiProperty({ type: [ConversationResumeDto] })
  conversations!: ConversationResumeDto[];

  @ApiProperty({ description: 'Vrai s’il reste des conversations plus anciennes.' })
  suite!: boolean;
}

/** Champs absents : inchangés. `null` est refusé. */
export class ModifierConversationDto {
  @ApiPropertyOptional({ minLength: 1, maxLength: 120 })
  @ValidateIf((_, valeur) => valeur !== undefined)
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  titre?: string;

  @ApiPropertyOptional()
  @ValidateIf((_, valeur) => valeur !== undefined)
  @IsBoolean()
  epinglee?: boolean;
}

export class MessageAssistantDto {
  @ApiProperty({ enum: ['UTILISATEUR', 'ASSISTANT'] })
  role!: 'UTILISATEUR' | 'ASSISTANT';

  @ApiProperty()
  texte!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  creeLe!: Date;

  @ApiProperty({ type: ComplementDto, nullable: true })
  complement!: ComplementDto | null;

  @ApiProperty({ type: DocumentAfficheDto, nullable: true })
  document!: DocumentAfficheDto | null;
}

export class ConversationDto extends ConversationResumeDto {
  @ApiProperty({ type: [MessageAssistantDto] })
  messages!: MessageAssistantDto[];

  @ApiProperty({ type: [ActionAssistantDto] })
  actions!: ActionAssistantDto[];

  @ApiProperty({ type: [ElementResumeDto] })
  elements!: ElementResumeDto[];
}

/** Ce que l'assistant sait faire, et ce que les droits de l'utilisateur permettent. */
export class CapaciteDto {
  @ApiProperty({ description: 'Nom technique de l’outil.' })
  nom!: string;

  @ApiProperty()
  titre!: string;

  @ApiProperty({ enum: ['consultation', 'action'] })
  genre!: 'consultation' | 'action';

  @ApiProperty({ type: [String], description: 'Noms des droits manquants ; vide si la fonction est permise.' })
  droitsManquants!: string[];
}
