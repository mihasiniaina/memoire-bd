import { GoogleGenAI, type Interactions } from '@google/genai';
import { Injectable, Logger } from '@nestjs/common';
import { setTimeout as attendre } from 'node:timers/promises';
import { env } from '../../../common/settings/env.validator.js';
import { ErreurAssistant, type CodeErreur } from '../domain/erreurs.js';
import { ModeleLangage, type AppelOutil, type DemandeModele, type ReponseModele } from './modele.port.js';

type Etape = Interactions.Step;
type EtapeRecue = Record<string, unknown> & { type: string };

const DELAI_MS = 60_000;
/** Au-delà, le service est saturé : recommencer ferait attendre l'utilisateur deux fois. */
const PANNE_RAPIDE_MS = 10_000;

/** Codes de l'API Gemini (page « API errors ») vers notre catalogue. */
const CODES: Record<string, CodeErreur> = {
  rate_limit_exceeded: 'LIMITE_MINUTE',
  too_many_requests: 'LIMITE_MINUTE',
  quota_exceeded: 'LIMITE_JOUR',
  authentication: 'CONFIGURATION',
  permission_denied: 'CONFIGURATION',
  payment_required: 'CONFIGURATION',
  model_not_found: 'CONFIGURATION',
  safety: 'BLOQUEE',
  recitation: 'BLOQUEE',
  language: 'BLOQUEE',
  prohibited_content: 'BLOQUEE',
  spii: 'BLOQUEE',
  blocklist: 'BLOQUEE',
  content_blocked: 'BLOQUEE',
  malformed_function_call: 'REPONSE_INVALIDE',
  malformed_tool_call: 'REPONSE_INVALIDE',
  unexpected_tool_call: 'REPONSE_INVALIDE',
  too_many_tool_calls: 'REPONSE_INVALIDE',
};

const STATUTS: Record<number, CodeErreur> = {
  400: 'REPONSE_INVALIDE',
  401: 'CONFIGURATION',
  402: 'CONFIGURATION',
  403: 'CONFIGURATION',
  404: 'CONFIGURATION',
  413: 'TROP_LONG',
  429: 'LIMITE_MINUTE',
};

interface ErreurRecue {
  code?: unknown;
  message?: unknown;
}

/** Lit le code et le statut d'une erreur du SDK ou du flux, sans dépendre de sa classe. */
export function classer(erreur: unknown): { code: CodeErreur; trace: string } {
  const { status, error } = (erreur ?? {}) as { status?: number; error?: ErreurRecue & { error?: ErreurRecue } };
  const { code: brut, message } = error?.error?.code ? error.error : (error ?? {});
  const recu = typeof brut === 'string' ? brut : '';
  const connu = CODES[recu] ?? STATUTS[status ?? 0] ?? 'INDISPONIBLE';
  // Le même code sert pour la minute et pour le jour : seul le message les distingue.
  const code = connu === 'LIMITE_MINUTE' && typeof message === 'string' && /per day/i.test(message) ? 'LIMITE_JOUR' : connu;
  return { code, trace: `${status ?? 'réseau'} ${recu}`.trim() };
}

/** Adaptateur de l'API Gemini (Interactions API, SDK officiel). */
@Injectable()
export class GeminiAdapter extends ModeleLangage {
  private readonly logger = new Logger(GeminiAdapter.name);
  /** Absent sans clé : l'application démarre, et l'assistant dit qu'il est mal configuré. */
  private readonly client = env.GEMINI_API_KEY ? new GoogleGenAI({ apiKey: env.GEMINI_API_KEY }) : null;

  async generer(
    demande: DemandeModele,
    surTexte: (morceau: string) => void,
    signal: AbortSignal,
  ): Promise<ReponseModele> {
    let texteEnvoye = false;
    const debut = Date.now();
    const suivre = (morceau: string) => {
      texteEnvoye = true;
      surTexte(morceau);
    };
    for (let essai = 1; ; essai++) {
      try {
        return await this.appeler(demande, suivre, signal);
      } catch (erreur) {
        if (signal.aborted) throw erreur;
        const { code, trace } = erreur instanceof ErreurAssistant ? { code: erreur.code, trace: 'flux' } : classer(erreur);
        // Ni la question ni la réponse dans les logs : elles peuvent contenir des données de santé.
        this.logger.warn(`API Gemini : ${code} (${trace})`);
        // Une panne rapide est retentée une fois, sauf si du texte est déjà affiché.
        if (code !== 'INDISPONIBLE' || essai > 1 || texteEnvoye || Date.now() - debut > PANNE_RAPIDE_MS) throw new ErreurAssistant(code);
        await attendre(1_000, undefined, { signal });
      }
    }
  }

  private async appeler(
    { consigne, outils, messages, etapes }: DemandeModele,
    surTexte: (morceau: string) => void,
    signal: AbortSignal,
  ): Promise<ReponseModele> {
    const input: Etape[] = messages.map(({ auteur, texte }) => ({
      type: auteur === 'utilisateur' ? ('user_input' as const) : ('model_output' as const),
      content: [{ type: 'text' as const, text: texte }],
    }));
    for (const { brut, resultats } of etapes) {
      input.push(...(brut as Etape[]));
      for (const { appel, contenu, erreur } of resultats) {
        input.push({ type: 'function_result', call_id: appel.id, name: appel.nom, result: contenu, is_error: erreur });
      }
    }
    if (!this.client) throw new ErreurAssistant('CONFIGURATION');
    const flux = await this.client.interactions.create(
      {
        model: env.ASSISTANT_MODELE,
        system_instruction: consigne,
        input,
        tools: outils.map(({ nom, description, parametres }) => ({
          type: 'function' as const,
          name: nom,
          description,
          parameters: parametres,
        })),
        generation_config: { thinking_level: 'low', max_output_tokens: 16_384 },
        // Rien n'est gardé chez Google pour relire la conversation : l'historique est chez nous.
        store: false,
        stream: true,
      },
      { signal, maxRetries: 0, timeout_ms: DELAI_MS },
    );

    const recues: EtapeRecue[] = [];
    const fragments = new Map<number, string>();
    let statut = '';
    let usage: { total_input_tokens?: number; total_output_tokens?: number; total_thought_tokens?: number } | undefined;
    for await (const evenement of flux) {
      if (evenement.event_type === 'error') {
        throw new ErreurAssistant(classer({ error: evenement.error }).code);
      } else if (evenement.event_type === 'step.start') {
        recues[evenement.index] = { ...evenement.step };
        // Une étape de texte peut arriver déjà commencée.
        if (evenement.step.type === 'model_output') {
          for (const bloc of evenement.step.content ?? []) if (bloc.type === 'text' && bloc.text) surTexte(bloc.text);
        }
      } else if (evenement.event_type === 'step.delta') {
        const etape = recues[evenement.index];
        const { delta } = evenement;
        if (!etape) throw new ErreurAssistant('REPONSE_INVALIDE');
        if (delta.type === 'text') {
          etape.content = [{ type: 'text', text: lireTexte(etape) + delta.text }];
          surTexte(delta.text);
        } else if (delta.type === 'arguments_delta') {
          fragments.set(evenement.index, (fragments.get(evenement.index) ?? '') + (delta.arguments ?? ''));
        } else if (delta.type === 'thought_signature') {
          etape.signature = `${(etape.signature as string | undefined) ?? ''}${delta.signature ?? ''}`;
        }
      } else if (evenement.event_type === 'interaction.completed') {
        ({ status: statut, usage } = evenement.interaction);
      }
    }
    for (const [index, json] of fragments) {
      try {
        recues[index].arguments = JSON.parse(json);
      } catch {
        throw new ErreurAssistant('REPONSE_INVALIDE');
      }
    }
    const brut = recues.filter(Boolean);
    const appels = brut
      .filter(({ type }) => type === 'function_call')
      .map((etape): AppelOutil => ({ id: String(etape.id), nom: String(etape.name), arguments: etape.arguments }));
    const complet = statut === 'completed' || statut === 'requires_action';
    return {
      brut,
      // Une réponse coupée peut contenir un appel incomplet : on n'exécute rien.
      appels: complet ? appels : [],
      ...(!complet && { probleme: statut === 'incomplete' ? 'REPONSE_COUPEE' : 'REPONSE_INVALIDE' }),
      jetonsEntree: usage?.total_input_tokens ?? 0,
      jetonsSortie: (usage?.total_output_tokens ?? 0) + (usage?.total_thought_tokens ?? 0),
    };
  }
}

const lireTexte = (etape: EtapeRecue): string =>
  ((etape.content as { text?: string }[] | undefined) ?? []).map(({ text }) => text ?? '').join('');
