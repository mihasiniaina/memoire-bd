import {
  GRAPHE_SUPPRESSION,
  estModeleSuppression,
} from './domain/graphe-suppression.js';
import type { ElementArbre } from './demande-suppression.service.js';
import type {
  DemandeSuppressionDto,
  DemandeSuppressionResumeDto,
  ElementArbreDto,
} from './dtos/demande-suppression.dto.js';

const typeDe = (modele: string) =>
  estModeleSuppression(modele) ? GRAPHE_SUPPRESSION[modele].type : modele;

type Acteur = { id: number; nom: string };
type DemandeLue = {
  id: number;
  racineModele: string;
  racineLibelle: string;
  avecFilles: boolean;
  motif: string;
  statut: DemandeSuppressionResumeDto['statut'];
  demandeePar: Acteur;
  demandeeLe: Date;
  decideePar: Acteur | null;
  decideeLe: Date | null;
  commentaireDecision: string | null;
};

export function versResume(
  demande: DemandeLue & { _count?: { elements: number }; elements?: unknown[] },
): DemandeSuppressionResumeDto {
  return {
    id: demande.id,
    racineModele: demande.racineModele,
    racineType: typeDe(demande.racineModele),
    racineLibelle: demande.racineLibelle,
    avecFilles: demande.avecFilles,
    motif: demande.motif,
    statut: demande.statut,
    demandeePar: demande.demandeePar,
    demandeeLe: demande.demandeeLe.toISOString(),
    decideePar: demande.decideePar,
    decideeLe: demande.decideeLe?.toISOString() ?? null,
    commentaireDecision: demande.commentaireDecision,
    nombreElements: demande._count?.elements ?? demande.elements?.length ?? 0,
  };
}

export function versDetail(
  demande: DemandeLue & {
    elements: {
      modele: string;
      identifiant: string;
      role: ElementArbreDto['role'];
      parent: string | null;
      libelle: string;
    }[];
  },
): DemandeSuppressionDto {
  return {
    ...versResume(demande),
    elements: demande.elements.map((element) => ({
      cle: `${element.modele}:${element.identifiant}`,
      modele: element.modele,
      type: typeDe(element.modele),
      identifiant: element.identifiant,
      role: element.role,
      parent: element.parent,
      libelle: element.libelle,
    })),
  };
}

export const versElementArbre = (element: ElementArbre): ElementArbreDto => ({
  modele: element.modele,
  type: element.type,
  identifiant: element.identifiant,
  role: element.role,
  parent: element.parent,
  libelle: element.libelle,
});
