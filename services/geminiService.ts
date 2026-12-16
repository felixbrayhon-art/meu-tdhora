
import type { GoogleGenAI } from "@google/genai";
import { descansoAposFalha, esperaDoProvedor } from '../utils/orcamentoDeEspera';
import { questoesUsaveis } from '../utils/questoesUsaveis';
import { applySourceGuard, TopicSource } from './topicSource';
import { gatherSources, sourcesPromptBlock, fetchLegalSourceForQuestions } from './lessonSources';
import { buildVerifiedQuestions, gatherQuestionSources, questionGenerationRules, doctrineNotes } from './questionQuality';
import { StudyProfile, EditalConfig, StudySubject, DaySchedule, QuizQuestion, ExplanationStyle, IllustratedLesson, ConsensoFontes } from "../types";
// O SDK do Firebase não é importado aqui: este arquivo é alcançado pelo pacote inicial (o Hub e
// o FishCompanion o importam), então um `import { auth }` estático punha app + auth + firestore
// na primeira tela de todo aluno. Daqui só sai o que o carregador preguiçoso expõe.
import { temSessaoAgora, tokenDoAluno } from "../src/lib/firebaseLazy";

// The Gemini SDK is heavy (hundreds of kB): it is loaded on the first AI call, not with the app.
// `Type` mirrors the SDK's enum (plain strings), so the response schemas below need no SDK at load time.
const Type = { STRING: 'STRING', NUMBER: 'NUMBER', INTEGER: 'INTEGER', BOOLEAN: 'BOOLEAN', ARRAY: 'ARRAY', OBJECT: 'OBJECT' } as any;
let aiPromise: Promise<GoogleGenAI> | null = null;
const getAI = (): Promise<GoogleGenAI> => {
  if (!aiPromise) {
    aiPromise = import("@google/genai")
      .then(({ GoogleGenAI }) => new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || '' }))
      .catch((error) => { aiPromise = null; throw error; });
  }
  return aiPromise;
};

// Medido no proxy em 15/12/2026, seis chamadas iguais: gemini-3.8-flash devolveu 504, 504, 503,
// 43 s, 7 s e 2 s — metade das tentativas morre no tempo limite do servidor. gemini-3.5-flash
// respondeu as tres vezes, entre 11 s e 15 s. Vale so quando GEMINI_API_KEY existe (SDK direto,
// normalmente so no dev local): em producao os provedores do proxy trocam o modelo pelo deles.
const DEFAULT_MODEL = 'gemini-3.5-flash'; // GA flash model: best balance of quality/cost for rich content generation
const LITE_MODEL = 'gemini-3.5-flash-lite'; // Cheapest/fastest: trivial, low-latency calls (counting, short greetings)
const PRO_MODEL = 'gemini-3.1-pro-preview'; // Highest precision for extraction tasks

// Custom error class for API issues
export class AIError extends Error {
  constructor(public message: string, public status?: number, public code?: string) {
    super(message);
    this.name = 'AIError';
  }
}

// Cota diária do próprio app (api/ai.ts), e não limite de um provedor: a mensagem já vem
// pronta do servidor e deve chegar ao aluno como está, sem virar "tente outro provedor".
export class CotaDoAppError extends Error {
  constructor(message: string, public precisaEntrar = false) {
    super(message);
    this.name = 'CotaDoAppError';
  }
}

const handleAIError = (error: any) => {
  if (error instanceof CotaDoAppError) {
    throw new AIError(error.message, 429, error.precisaEntrar ? 'COTA_VISITANTE' : 'COTA_DIARIA');
  }
  console.error("AI Error raw:", error);

  // Extract error info from different formats the SDK might throw
  const errorObj = error?.error || error;
  const nestedMessages = Array.isArray(error?.errors)
    ? error.errors.map((item: any) => item?.message).filter((message: unknown): message is string => typeof message === 'string')
    : [];
  const errorMessage = [errorObj?.message || error?.message || String(error), ...nestedMessages].join(' | ');
  const errorStatus = errorObj?.code || errorObj?.status || error?.status || 0;
  const normalizedMessage = String(errorMessage).toLowerCase();

  if (String(errorMessage).startsWith('FreeLLMAPI:')) {
    throw new AIError(String(errorMessage), errorStatus || undefined, 'FREELLMAPI_ERROR');
  }
  
  if (String(errorStatus) === '429' || /\b429\b|RESOURCE_EXHAUSTED|rate[ _-]?limit|too many requests|insufficient_quota/i.test(errorMessage)) {
    throw new AIError("Os provedores de IA atingiram um limite temporário de uso. Aguarde a cota renovar ou selecione outro provedor habilitado.", 429, 'PROVIDER_RATE_LIMIT');
  }

  if (String(errorStatus) === '503' || /\b503\b|high demand|UNAVAILABLE/i.test(errorMessage)) {
    throw new AIError("Os provedores de IA estão temporariamente indisponíveis. Aguarde alguns instantes e tente novamente.", 503, 'PROVIDER_UNAVAILABLE');
  }
  
  if (String(errorStatus) === '401' || /invalid api key|api key is invalid|no auth credentials|unauthorized|authentication failed/i.test(normalizedMessage)) {
    throw new AIError("A autenticação do provedor de IA falhou. Verifique a chave e a configuração desse provedor.", 401, 'INVALID_PROVIDER_KEY');
  }

  throw new AIError(errorMessage || "Não foi possível gerar a resposta. Verifique a conexão e a disponibilidade dos provedores de IA.");
};

// Heuristic for "this string field was cut off mid-sentence" — catches a
// dangling comma/no-terminator ending and an unmatched quote (e.g. a model
// that starts "Exemplos: '" and never gets to close it). Not perfect, but
// cheap and catches the truncation shapes actually seen from free models.
const looksTruncated = (s: string): boolean => {
  const t = (s || '').trim();
  if (t.length < 60) return true;
  if (!/[.!?…”’"')]$/.test(t)) return true;
  const singleQuotes = (t.match(/'/g) || []).length;
  const doubleQuotes = (t.match(/"/g) || []).length;
  if (singleQuotes % 2 !== 0 || doubleQuotes % 2 !== 0) return true;
  return false;
};

const safeAIJsonParse = (text: string) => {
  if (!text) throw new AIError("A IA retornou uma resposta vazia.");
  
  try {
    // Attempt standard parse
    return JSON.parse(text);
  } catch (e) {
    console.warn("Standard JSON parse failed, trying extraction:", e);
    
    // If it fails, try to extract from code blocks
    const match = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
    if (match && match[1]) {
      try {
        return JSON.parse(match[1]);
      } catch (e2) {
        console.error("JSON parse failed even after extraction:", e2);
      }
    }
    
    // Last ditch: remove any non-json leading/trailing chars
    const firstBrace = text.indexOf('{');
    const lastBrace = text.lastIndexOf('}');
    const firstBracket = text.indexOf('[');
    const lastBracket = text.lastIndexOf(']');
    
    let start = -1;
    let end = -1;
    
    if (firstBrace !== -1 && (firstBracket === -1 || firstBrace < firstBracket)) {
      start = firstBrace;
      end = lastBrace;
    } else if (firstBracket !== -1) {
      start = firstBracket;
      end = lastBracket;
    }

    if (start !== -1 && end !== -1 && end > start) {
      const cleaned = text.substring(start, end + 1);
      try {
        return JSON.parse(cleaned);
      } catch (e3) {
         console.error("Deep cleanup JSON parse failed:", e3);
      }
    }
    
    throw new AIError("A IA não retornou um formato de dados válido (JSON corrompido). Tente gerar novamente.");
  }
};

// Keep Gemini retries short so network, provider, or malformed-response
// failures advance quickly to the next AI provider.
const generateContentWithRetry = async (params: any, maxRetries = 2) => {
  // Providers ranked ahead of Gemini are tried in order; if all of them fail
  // the Gemini loop below runs and the callers' fallbacks cover what remains.
  let lastProviderError: unknown;
  await carregarStatusDosProvedores();
  // Quem ainda pode ser tentado depois de cada um. Um provedor com fila atrás
  // não merece 40 segundos de espera: se ele demora, o próximo pode responder
  // em um. Medido numa Aula Guiada real, 68 dos ~100 segundos eram isso.
  const fila = getProviderOrder().filter((id) => id !== 'gemini' && isProviderConfigured(id));
  const temGemini = Boolean(process.env.GEMINI_API_KEY);
  for (let posicao = 0; posicao < fila.length; posicao++) {
    const providerId = fila[posicao];
    const alternativasRestantes = (fila.length - 1 - posicao) + (temGemini ? 1 : 0);
    try {
      if (providerId === 'groq') return await generateGroqContent(params, alternativasRestantes);
      if (providerId === 'openrouter') return await generateOpenRouterContent(params);
      if (providerId === 'cloudflare') return await generateProxyContent('cloudflare', CLOUDFLARE_MODELS, params, alternativasRestantes);
      if (providerId === 'google') return await generateProxyContent('google', GOOGLE_MODELS, params, alternativasRestantes);
      return await generateFreeLLMAPIContent(params);
    } catch (error) {
      if (error instanceof CotaDoAppError) throw error; // cota do app: trocar de provedor não adianta
      lastProviderError = error;
      coolDownProviderAfterFailure(providerId, error);
      console.warn(`[ai] ${providerId} indisponível; tentando o próximo provedor:`, error);
    }
  }

  // Gemini is optional: without its key there is nothing to retry, so report the last provider error right away.
  if (!process.env.GEMINI_API_KEY) {
    throw lastProviderError ?? new Error('Nenhum provedor de IA está configurado neste app.');
  }

  let delay = 2000;
  let lastError;

  for (let i = 0; i < maxRetries; i++) {
    try {
      return await (await getAI()).models.generateContent(params);
    } catch (error: any) {
      lastError = error;

      const errorObj = error?.error || error;
      const errorMessage = errorObj?.message || error?.message || "";
      const errorStatus = String(errorObj?.code || errorObj?.status || error?.status || "");

      const isTransient =
        errorStatus === "503" ||
        errorStatus === "500" ||
        errorStatus === "429" ||
        errorMessage.includes('503') ||
        errorMessage.includes('500') ||
        errorMessage.includes('429') ||
        errorMessage.includes('high demand') ||
        errorMessage.includes('UNAVAILABLE') ||
        errorMessage.includes('RESOURCE_EXHAUSTED');

      if (isTransient && i < maxRetries - 1) {
        const isQuota = errorStatus === "429" || errorMessage.includes('429') || errorMessage.includes('RESOURCE_EXHAUSTED');
        // Exponential backoff with jitter
        const jitter = Math.random() * 1000;
        const retryDelay = OPENROUTER_ENABLED ? (1500 + jitter) : ((isQuota ? 15000 : delay) + jitter);

        console.warn(`IA ocupada ou limite atingido (Tentativa ${i + 1}/${maxRetries}). Tentando novamente em ${Math.round(retryDelay)}ms...`);
        await new Promise(resolve => setTimeout(resolve, retryDelay));
        delay *= 2;
        continue;
      }
      throw error;
    }
  }
  throw lastError;
};

// --- OpenRouter fallback ---
// Only kicks in when the Gemini key above is rate-limited (429), the Google
// backend is overloaded (503), or the key itself is invalid/missing. Never
// used when Gemini succeeds. Tries free OpenRouter models in order until one
// answers — each model's free tier is its own shared, rate-limited pool
// (confirmed live: at any given moment some of the 6 below are 429/503 while
// others answer fine), so the list is intentionally longer than 1-2 entries.
// thinkingmachines/inkling(-small) and the coding-only models (poolside,
// cohere/north-mini-code) are excluded: the former 403s outside an agentic
// harness, the latter are coding-specialized and add no value here.
// Provider keys are no longer in the browser bundle: Groq and OpenRouter go through /api/ai (server-side).
// These flags only tell the client whether the server has the provider configured.
const OPENROUTER_ENABLED = Boolean(process.env.OPENROUTER_ENABLED);
const OPENROUTER_FALLBACK_MODELS = [
  // Conferido ao vivo em 2026-11-17: nvidia/nemotron-3-super-120b-a12b:free e
  // qwen/qwen3.8-27b:free sairam do plano gratuito e devolvem 404 ("This model
  // is unavailable for free") em toda chamada. Como a corrida leva 3 modelos
  // por vez, o super-120b queimava uma das tres vagas da primeira rodada.
  // Re-checar esta lista de tempos em tempos: o catalogo gratuito muda.
  'nvidia/nemotron-3.5-lightning:free',
  'nvidia/nemotron-3-ultra-550b-a55b:free',
  'google/gemma-4-31b-it:free',
  'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
];
// A free model's own backend can hang well past a normal request (confirmed
// live: one of these timed out at 30s+ with nothing wrong on our end) — cap
// each attempt so a single stuck model can't stall the whole chain.
const OPENROUTER_PER_MODEL_TIMEOUT_MS = 20000;
// Trying models strictly one-at-a-time means a single stuck model (confirmed
// live: nemotron-3-super hung the full 20s twice in a row) delays every
// model behind it. Racing a few at once — first success wins — fixes that:
// a hung model just loses the race instead of blocking it. Batched rather
// than all 6 at once, to avoid hammering the whole free pool per call.
// Cada tentativa, mesmo falha, consome uma requisicao do limite diario da
// OpenRouter (50/dia em conta sem credito, 1000 com). Correr 3 modelos de
// saida gastava 3 por resposta. Agora comecamos com 1 e so alargamos se ele
// falhar ou travar, entao o caso comum custa um terco do que custava.
const OPENROUTER_RACE_SCHEDULE = [1, 2, 3];

// Groq runs its own LPU hardware rather than aggregating third-party free
// endpoints like OpenRouter's ":free" pool does, so it doesn't share that
// pool's "all 6 congested at once" failure mode — tried first, ahead of
// OpenRouter, for exactly that reason. gpt-oss-120b is the primary (best
// quality); gpt-oss-20b is the backup (faster, separate daily quota, in case
// the primary's is already spent). Confirmed against this account's actual
// /openai/v1/models listing — Groq's catalog changes over time, so re-check
// that endpoint if either model ever 404s with "does not exist".
const GROQ_ENABLED = Boolean(process.env.GROQ_ENABLED);

// Groq and OpenRouter calls go through our own server (/api/ai) so the provider keys never reach the browser.
// FreeLLMAPI needs a signed-in user; Groq/OpenRouter also work for visitors (the server rate-limits them).
const canUseAIProxy = (): boolean => import.meta.env.DEV || temSessaoAgora();

// While a question set or lesson is generated, AI calls carry the topic so the server can add excerpts
// from the private study-material base (functions/_lib/fontes.ts). Only the topic leaves the browser;
// the material itself is added on the server and never sent back.
let fontesTopic: string | null = null;
let consensoColetado: ConsensoFontes | null = null;
const readConsenso = (response: Response) => {
  const [nivel, pct, fontes, divergencias] = (response.headers.get('x-consenso') || '').split(';');
  if (nivel !== 'ALTO' && nivel !== 'MEDIO' && nivel !== 'BAIXO') return;
  const next: ConsensoFontes = { nivel, confianca: Number(pct) / 100, fontes: Number(fontes), divergencias: Number(divergencias) };
  if (!consensoColetado || next.confianca >= consensoColetado.confianca) consensoColetado = next;
};
// Adds the consensus found while generating to the result: to every generated question, or to the lesson object.
const withConsenso = <T,>(result: T, consenso: ConsensoFontes | null): T => {
  if (!consenso || !result || typeof result !== 'object' || Array.isArray(result)) return result;
  const out: any = { ...(result as any) };
  if (Array.isArray(out.questions)) out.questions = out.questions.map((q: any) => (q && !q.fromBank && !q.fromFlashcard ? { ...q, consenso } : q));
  else out.consenso = consenso;
  return out;
};
const withFontes = async <T>(topic: string, run: () => Promise<T>): Promise<T> => {
  const previous = fontesTopic;
  const previousConsenso = consensoColetado;
  fontesTopic = topic;
  consensoColetado = null;
  try {
    return withConsenso(await run(), consensoColetado);
  } finally {
    fontesTopic = previous;
    consensoColetado = previousConsenso;
  }
};
const attachFontes = (body: string): string => {
  if (!fontesTopic) return body;
  try {
    return JSON.stringify({ ...JSON.parse(body), fontes: { query: fontesTopic } });
  } catch {
    return body;
  }
};

const aiProxyFetch = async (provider: 'groq' | 'openrouter' | 'cloudflare' | 'google', init: { body: string; signal?: AbortSignal }): Promise<Response> => {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const token = await tokenDoAluno();
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`/api/ai?provider=${provider === 'google' ? 'gemini' : provider}`, { method: 'POST', headers, body: attachFontes(init.body), signal: init.signal });
  readConsenso(response);
  // Cota diária do app esgotada: é decisão do nosso servidor, não falta de cota do provedor.
  // Para a cadeia aqui, senão todos os provedores seriam tentados e punidos à toa.
  if (response.status === 429 && response.headers.get('X-Cota-Esgotada')) {
    const corpo = await response.clone().json().catch(() => ({} as any));
    throw new CotaDoAppError(
      typeof corpo?.error === 'string' ? corpo.error : 'Você atingiu o limite de uso da IA de hoje.',
      corpo?.precisaEntrar === true,
    );
  }
  return response;
};

const GROQ_MODELS = ['openai/gpt-oss-120b', 'openai/gpt-oss-20b'];
const GROQ_TIMEOUT_MS = 20000;
const FREELLMAPI_TIMEOUT_MS = 56000;
// FreeLLMAPI is reached through our own server (/api/freellmapi): the gateway URL and key stay in server
// environment variables. The browser only gets a flag saying whether the server has it configured.
const FREELLMAPI_ENABLED = Boolean(process.env.FREELLMAPI_ENABLED);
// Keep failing providers out of the current session briefly so every stage of
// a multi-pass question review does not repeat requests against a spent quota.
const providerCooldownUntil = new Map<string, number>();
const providerErrorText = (error: any): string => {
  const messages = [error?.message, ...(Array.isArray(error?.errors) ? error.errors.map((item: any) => item?.message) : [])];
  return messages.filter((item): item is string => typeof item === 'string').join(' | ');
};
const isRateLimitError = (error: any): boolean =>
  error?.status === 429 ||
  error?.code === 429 ||
  /\b429\b|rate[ _-]?limit|too many requests|RESOURCE_EXHAUSTED|Limite de Cota/i.test(
    `${providerErrorText(error)} ${String(error?.message ?? error ?? '')}`,
  );
const coolDownProviderAfterFailure = (providerId: string, error: any) => {
  const message = providerErrorText(error);
  const cooldownMs = descansoAposFalha(providerId, message);
  if (!cooldownMs) return;
  providerCooldownUntil.set(providerId, Date.now() + cooldownMs);
  console.warn(`[ai] ${providerId} em pausa por ${Math.round(cooldownMs / 1000)}s após falha temporária.`);
};
const isProviderCoolingDown = (providerId: string): boolean => (providerCooldownUntil.get(providerId) ?? 0) > Date.now();
// Every failed AI generation should try the next configured provider, including
// network/timeout errors and malformed or incomplete model output.
const shouldTryProviderFallbacks = (error: any): boolean =>
  error?.name !== 'AbortError' && error?.name !== 'CanceledError' &&
  // A cota é do app inteiro: trocar de provedor não resolve e só gasta requisição.
  !(error instanceof CotaDoAppError);

const requestFreeLLMAPI = async (body: Record<string, unknown>): Promise<any> => {
  if (!FREELLMAPI_ENABLED) throw new Error('FreeLLMAPI não foi configurado neste app.');
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const token = await tokenDoAluno();
  if (token) headers.Authorization = `Bearer ${token}`;
  else if (!import.meta.env.DEV) throw new Error('Entre na sua conta Google para usar o FreeLLMAPI.');
  // The server picks the model, checks that this account is allowed and holds the gateway key.
  const response = await fetch('/api/freellmapi', {
    method: 'POST',
    headers,
    body: attachFontes(JSON.stringify(body)),
    signal: AbortSignal.timeout(FREELLMAPI_TIMEOUT_MS),
  });

  readConsenso(response);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = typeof data?.error === 'string' ? data.error : `HTTP ${response.status}`;
    throw new Error(`FreeLLMAPI: ${message}`);
  }
  return { ...data, routedVia: response.headers.get('x-routed-via') || undefined };
};

const readFreeLLMAPIText = (data: any): string => {
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content === 'string') return content.trim();
  if (Array.isArray(content)) return content.map((part) => typeof part?.text === 'string' ? part.text : '').join('').trim();
  return '';
};

const callFreeLLMAPIJson = async (
  systemInstruction: string | undefined,
  userPrompt: string,
  schema: any,
  schemaName: string,
  validate?: (parsed: any) => boolean,
  maxTokens = 24000,
): Promise<any> => {
  const jsonPrompt = `${userPrompt}\n\nFormato de saída obrigatório: retorne somente um objeto JSON válido, sem Markdown ou texto antes/depois. Siga este schema e os nomes de campos exatamente (${schemaName}):\n${JSON.stringify(schema)}`;
  const data = await requestFreeLLMAPI({
    messages: [
      ...(systemInstruction ? [{ role: 'system', content: systemInstruction }] : []),
      { role: 'user', content: jsonPrompt },
    ],
    // Groq's OpenAI-compatible JSON Schema mode rejects otherwise valid
    // outputs for this model. JSON object mode keeps the response parseable;
    // the schema is included explicitly in the prompt and validated locally.
    response_format: { type: 'json_object' },
    temperature: 0.3,
    max_tokens: Math.min(Math.max(maxTokens, 256), 24000),
  });
  const text = readFreeLLMAPIText(data);
  if (!text) throw new Error('FreeLLMAPI retornou uma resposta vazia.');
  const parsed = safeAIJsonParse(text);
  if (validate && !validate(parsed)) throw new Error('FreeLLMAPI retornou conteúdo incompleto.');
  console.warn(`[fallback] Gemini indisponível; FreeLLMAPI respondeu${data.routedVia ? ` via ${data.routedVia}` : ''}.`);
  return parsed;
};

const callFreeLLMAPIText = async (
  systemInstruction: string | undefined,
  messages: { role: string, content: string }[],
  temperature = 0.6,
): Promise<string> => {
  const data = await requestFreeLLMAPI({
    messages: [...(systemInstruction ? [{ role: 'system', content: systemInstruction }] : []), ...messages],
    temperature,
    max_tokens: 8000,
  });
  const text = readFreeLLMAPIText(data);
  if (!text) throw new Error('FreeLLMAPI retornou uma resposta vazia.');
  console.warn(`[fallback] Gemini indisponível; FreeLLMAPI respondeu${data.routedVia ? ` via ${data.routedVia}` : ''}.`);
  return text;
};

// Races a small OpenRouter batch for latency, but stops the whole batch as soon
// as the provider returns 429 so one exhausted quota does not trigger more calls.
const raceOpenRouterModels = async <T,>(attempt: (model: string, signal: AbortSignal) => Promise<T>): Promise<T> => {
  let lastError: any;
  let inicio = 0;
  for (let rodada = 0; inicio < OPENROUTER_FALLBACK_MODELS.length; rodada++) {
    const tamanho = OPENROUTER_RACE_SCHEDULE[Math.min(rodada, OPENROUTER_RACE_SCHEDULE.length - 1)];
    const batch = OPENROUTER_FALLBACK_MODELS.slice(inicio, inicio + tamanho);
    inicio += tamanho;
    const controller = new AbortController();
    let rejectOnRateLimit: (error: any) => void = () => {};
    const rateLimit = new Promise<never>((_, reject) => { rejectOnRateLimit = reject; });
    const attempts = batch.map(async (model) => {
      try {
        return await attempt(model, controller.signal);
      } catch (error) {
        if (isRateLimitError(error)) {
          controller.abort(error);
          rejectOnRateLimit(error);
        }
        throw error;
      }
    });
    try {
      const winner = await Promise.race([Promise.any(attempts), rateLimit]);
      // Stop losing requests as soon as one valid model answers to avoid
      // burning quota on background calls for every verification stage.
      controller.abort();
      return winner;
    } catch (aggregateError: any) {
      controller.abort();
      lastError = aggregateError;
      if (isRateLimitError(aggregateError)) throw aggregateError;
    }
  }
  throw lastError || new Error('Fallback OpenRouter indisponível.');
};

const combineAbortSignals = (...signals: AbortSignal[]): AbortSignal => {
  const controller = new AbortController();
  for (const signal of signals) {
    if (signal.aborted) {
      controller.abort(signal.reason);
      break;
    }
    signal.addEventListener('abort', () => controller.abort(signal.reason), { once: true });
  }
  return controller.signal;
};

// Converts a Gemini-style responseSchema (Type.OBJECT/STRING/ARRAY/...) into
// plain JSON Schema, so every function's existing schema object can be
// reused as-is for the OpenRouter fallback instead of hand-duplicated.
const toJsonSchema = (googleSchema: any): any => {
  if (!googleSchema || typeof googleSchema !== 'object') return googleSchema;
  const { type, properties, items, ...rest } = googleSchema;
  const out: any = { ...rest };
  if (type) out.type = String(type).toLowerCase();
  if (properties) out.properties = Object.fromEntries(Object.entries(properties).map(([k, v]) => [k, toJsonSchema(v)]));
  if (items) out.items = toJsonSchema(items);
  return out;
};

type AIProviderId = 'groq' | 'cloudflare' | 'openrouter' | 'freellmapi' | 'google' | 'gemini';

// IA da propria Cloudflare, onde o app ja esta hospedado: cota separada das
// outras, sem chave nenhuma (o servidor usa o binding AI).
const CLOUDFLARE_MODELS = [
  '@cf/openai/gpt-oss-120b',
  '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
  // '@cf/qwen/qwen3-30b-a3b-fp8' saiu do catalogo do Workers AI: respondia 502 em toda chamada,
  // queimando a terceira tentativa da Cloudflare. O mistral abaixo respondeu em 1,1 s no mesmo teste.
  '@cf/mistralai/mistral-small-3.1-24b-instruct',
];

// Gemini pela camada compativel com OpenAI, sempre via nosso servidor: a chave
// fica so no servidor (GOOGLE_AI_API_KEY) e nunca entra no pacote do navegador.
const GOOGLE_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'];

// Prefer the working user-managed gateway before OpenRouter's currently rate-limited free pool.
// A OpenRouter vem depois da Cloudflare porque e a cota mais escassa (50/dia
// sem credito comprado); a da Cloudflare e nossa e nao depende de terceiros.
const DEFAULT_PROVIDER_ORDER: AIProviderId[] = ['groq', 'cloudflare', 'freellmapi', 'openrouter', 'google', 'gemini'];

const getPreferredAIProvider = (): AIProviderId | 'auto' => {
  try {
    const stats = JSON.parse(localStorage.getItem('focus_stats') || '{}');
    const provider = stats?.aiProvider;
    return DEFAULT_PROVIDER_ORDER.includes(provider) ? provider : 'auto';
  } catch {
    return 'auto';
  }
};

// The chosen provider goes first; the rest keep the default order.
const getProviderOrder = (): AIProviderId[] => {
  const preferred = getPreferredAIProvider();
  return preferred === 'auto'
    ? DEFAULT_PROVIDER_ORDER
    : [preferred, ...DEFAULT_PROVIDER_ORDER.filter((id) => id !== preferred)];
};

// Quem sabe mesmo quais provedores existem é o servidor: as chaves ficam lá. As flags
// GROQ_ENABLED/OPENROUTER_ENABLED são decididas na hora do build, pelo .env da máquina que
// publicou — e uma máquina sem .env gerava um app que ignorava Groq e OpenRouter em silêncio,
// mesmo com as chaves certinhas na Cloudflare. Por isso o app pergunta ao /api/ai.
let statusDoServidor: Record<string, boolean> | null = null;
let buscaDoStatus: Promise<void> | null = null;

const carregarStatusDosProvedores = (): Promise<void> => {
  if (statusDoServidor) return Promise.resolve();
  if (!buscaDoStatus) {
    buscaDoStatus = fetch('/api/ai', { signal: AbortSignal.timeout(8_000) })
      .then((res) => (res.ok ? res.json() : null))
      .then((dados) => {
        if (dados && typeof dados === 'object') statusDoServidor = dados as Record<string, boolean>;
      })
      .catch(() => { /* servidor mudo: segue com as flags do build */ })
      .finally(() => { buscaDoStatus = null; });
  }
  return buscaDoStatus;
};

const isProviderConfigured = (id: AIProviderId): boolean => {
  if (isProviderCoolingDown(id)) return false;
  if (id === 'freellmapi') return FREELLMAPI_ENABLED && canUseAIProxy();
  if (statusDoServidor) {
    if (id === 'groq') return statusDoServidor.groq === true;
    if (id === 'openrouter') return statusDoServidor.openrouter === true;
    if (id === 'cloudflare') return statusDoServidor.cloudflare === true;
    if (id === 'google') return statusDoServidor.gemini === true;
  }
  if (id === 'groq') return GROQ_ENABLED;
  if (id === 'openrouter') return OPENROUTER_ENABLED;
  return true;
};

const contentToMessages = (contents: any): { role: string; content: string }[] => {
  if (typeof contents === 'string') return [{ role: 'user', content: contents }];
  if (!Array.isArray(contents)) return [];
  return contents.map((item: any) => {
    const role = item?.role === 'model' || item?.role === 'assistant' ? 'assistant' : 'user';
    const parts = Array.isArray(item?.parts) ? item.parts : [];
    const content = typeof item === 'string'
      ? item
      : typeof item?.content === 'string'
        ? item.content
        : parts.map((part: any) => typeof part?.text === 'string' ? part.text : '').join('\n');
    return { role, content };
  }).filter((message) => message.content.trim());
};

async function generateFreeLLMAPIContent(params: any): Promise<{ text: string }> {
  const config = params?.config || {};
  const systemInstruction = typeof config.systemInstruction === 'string' ? config.systemInstruction : undefined;
  const messages: { role: string; content: string }[] = [
    ...(systemInstruction ? [{ role: 'system', content: systemInstruction }] : []),
    ...contentToMessages(params?.contents),
  ];
  if (messages.length === 0) throw new Error('A solicitação não contém texto compatível com o FreeLLMAPI.');

  const schema = config.responseSchema ? toJsonSchema(config.responseSchema) : undefined;
  const wantsJson = config.responseMimeType === 'application/json';
  if (wantsJson && schema) {
    const schemaInstruction = `\n\nResponda somente com um objeto JSON válido, sem Markdown nem texto adicional. Siga este schema e preserve exatamente os nomes dos campos:\n${JSON.stringify(schema)}`;
    const lastUserMessage = [...messages].reverse().find((message) => message.role === 'user');
    if (lastUserMessage) lastUserMessage.content += schemaInstruction;
  }
  // The FreeLLMAPI router's OpenAI-compatible JSON Schema mode can reject valid
  // outputs from some routed models. JSON object mode is more broadly supported;
  // the requested schema is included in the prompt and parsed by the app.
  const responseFormat = wantsJson ? { type: 'json_object' } : undefined;
  const requestedTokens = Number(config.maxOutputTokens);
  const data = await requestFreeLLMAPI({
    messages,
    ...(responseFormat ? { response_format: responseFormat } : {}),
    temperature: typeof config.temperature === 'number' ? config.temperature : 0.5,
    max_tokens: Number.isFinite(requestedTokens) ? Math.min(Math.max(requestedTokens, 256), 24000) : 8000,
  });
  const text = readFreeLLMAPIText(data);
  if (!text) throw new Error('FreeLLMAPI retornou uma resposta vazia.');
  console.info(`[ai] Resposta gerada pelo FreeLLMAPI${data.routedVia ? ` via ${data.routedVia}` : ''}.`);
  return { text };
}

// Mesma forma de generateGroqContent, para a IA da Cloudflare e o Gemini.
async function generateProxyContent(provider: 'cloudflare' | 'google', models: string[], params: any, alternativasRestantes = 0): Promise<{ text: string }> {
  const config = params?.config || {};
  const systemInstruction = typeof config.systemInstruction === 'string' ? config.systemInstruction : undefined;
  const messages = [
    ...(systemInstruction ? [{ role: 'system', content: systemInstruction }] : []),
    ...contentToMessages(params?.contents),
  ];
  if (messages.length === 0) throw new Error('A solicitação não contém texto compatível.');
  const schema = config.responseSchema ? toJsonSchema(config.responseSchema) : undefined;
  const wantsJson = config.responseMimeType === 'application/json' && schema;
  const pedidos = Number(config.maxOutputTokens);
  const text = await callProxyModels(provider, models, (model) => ({
    model,
    messages: wantsJson ? addJsonSchemaInstructions(messages, schema, 'todahora_response') : messages,
    ...(wantsJson ? { response_format: { type: 'json_object' } } : {}),
    temperature: typeof config.temperature === 'number' ? config.temperature : 0.6,
    max_tokens: Math.min(Math.max(Number.isFinite(pedidos) ? pedidos : 8000, 256), 24000),
  }), esperaDoProvedor({ padraoMs: 45000, alternativasRestantes, preciso: Boolean(wantsJson) }));
  return { text };
}

async function generateGroqContent(params: any, alternativasRestantes = 0): Promise<{ text: string }> {
  const config = params?.config || {};
  const systemInstruction = typeof config.systemInstruction === 'string' ? config.systemInstruction : undefined;
  const messages = [
    ...(systemInstruction ? [{ role: 'system', content: systemInstruction }] : []),
    ...contentToMessages(params?.contents),
  ];
  if (messages.length === 0) throw new Error('A solicitação não contém texto compatível com o Groq.');

  const schema = config.responseSchema ? toJsonSchema(config.responseSchema) : undefined;
  const wantsJson = config.responseMimeType === 'application/json' && schema;
  const responseFormat = wantsJson ? { type: 'json_object' } : undefined;
  const requestMessages = wantsJson ? addJsonSchemaInstructions(messages, schema, 'todahora_response') : messages;
  const requestedTokens = Number(config.maxOutputTokens);
  let lastError: any;
  // Content that must be right (exam questions) only uses the 120B model: the 20B fallback writes confident but
  // wrong legal content. reasoning_effort "high" was tried and made Groq's JSON mode fail (HTTP 400) after ~40 s.
  const reasoningEffort = ['low', 'medium', 'high'].includes(config.reasoningEffort) ? config.reasoningEffort : undefined;
  const precise = config.preciseContent === true || reasoningEffort === 'high';
  const models = precise ? GROQ_MODELS.slice(0, 1) : GROQ_MODELS;
  for (const model of models) {
    try {
      const text = await callGroqModel(model, {
        messages: requestMessages,
        ...(responseFormat ? { response_format: responseFormat } : {}),
        // GPT-OSS can include its reasoning separately by default. Exclude it
        // from the API response so only the answer reaches our JSON parser and
        // avoid spending the completion budget on an unused field.
        include_reasoning: false,
        ...(reasoningEffort ? { reasoning_effort: reasoningEffort } : {}),
        temperature: typeof config.temperature === 'number' ? config.temperature : 0.5,
        max_completion_tokens: Number.isFinite(requestedTokens) ? Math.min(Math.max(requestedTokens, 256), 24000) : 8000,
      }, esperaDoProvedor({ padraoMs: precise ? 40000 : GROQ_TIMEOUT_MS, alternativasRestantes, preciso: precise }));
      console.info(`[ai] Resposta gerada pelo Groq (${model}).`);
      return { text };
    } catch (e: any) {
      lastError = e;
      // A 429 is a provider-wide quota signal; switching models on the same
      // account just creates more rejected requests and delays other providers.
      if (isRateLimitError(e)) break;
    }
  }
  throw lastError || new Error('Groq indisponível.');
}

async function generateOpenRouterContent(params: any): Promise<{ text: string }> {
  const config = params?.config || {};
  const systemInstruction = typeof config.systemInstruction === 'string' ? config.systemInstruction : undefined;
  const messages = [
    ...(systemInstruction ? [{ role: 'system', content: systemInstruction }] : []),
    ...contentToMessages(params?.contents),
  ];
  if (messages.length === 0) throw new Error('A solicitação não contém texto compatível com o OpenRouter.');

  const schema = config.responseSchema ? toJsonSchema(config.responseSchema) : undefined;
  const wantsJson = config.responseMimeType === 'application/json' && schema;
  const responseFormat = wantsJson ? { type: 'json_object' } : undefined;
  const requestMessages = wantsJson ? addJsonSchemaInstructions(messages, schema, 'todahora_response') : messages;
  const requestedTokens = Number(config.maxOutputTokens);
  return raceOpenRouterModels(async (model, raceSignal) => {
    const res = await aiProxyFetch('openrouter', {
      body: JSON.stringify({
        model,
        messages: requestMessages,
        ...(responseFormat ? { response_format: responseFormat } : {}),
        reasoning: { enabled: false },
        temperature: typeof config.temperature === 'number' ? config.temperature : 0.5,
        max_tokens: Number.isFinite(requestedTokens) ? Math.min(Math.max(requestedTokens, 256), 24000) : 8000,
      }),
      signal: combineAbortSignals(raceSignal, AbortSignal.timeout(OPENROUTER_PER_MODEL_TIMEOUT_MS)),
    });
    if (!res.ok) throw new Error(`OpenRouter (${model}) HTTP ${res.status}`);
    const data = await res.json();
    const text = data?.choices?.[0]?.message?.content;
    if (!text) throw new Error(`OpenRouter (${model}) retornou vazio`);
    console.info(`[ai] Resposta gerada pelo OpenRouter (${model}).`);
    return { text };
  });
}

const callOpenRouterJson = async (systemInstruction: string | undefined, userPrompt: string, schema: any, schemaName: string, validate?: (parsed: any) => boolean, maxTokens = 24000): Promise<any> => {
  return raceOpenRouterModels(async (model, raceSignal) => {
    try {
      const res = await aiProxyFetch('openrouter', {
        body: JSON.stringify({
          model,
          messages: addJsonSchemaInstructions([
            ...(systemInstruction ? [{ role: 'system', content: systemInstruction }] : []),
            { role: 'user', content: userPrompt },
          ], schema, schemaName),
          response_format: { type: 'json_object' },
          reasoning: { enabled: false }, // skip hidden reasoning trace: not needed for extraction/generation, and avoids it eating the completion budget on large payloads
          temperature: 0.3,
          max_tokens: Math.min(Math.max(maxTokens, 256), 24000),
        }),
        signal: combineAbortSignals(raceSignal, AbortSignal.timeout(OPENROUTER_PER_MODEL_TIMEOUT_MS)),
      });
      if (!res.ok) { console.warn(`[fallback] ${model} falhou: HTTP ${res.status}`); throw new Error(`OpenRouter (${model}) HTTP ${res.status}`); }
      const data = await res.json();
      const text = data?.choices?.[0]?.message?.content;
      if (!text) { console.warn(`[fallback] ${model} retornou conteúdo vazio.`); throw new Error(`OpenRouter (${model}) retornou vazio`); }
      const parsed = safeAIJsonParse(text);
      // Small free models routinely emit syntactically-valid JSON that's
      // semantically cut off (a field stops mid-sentence) instead of erroring
      // out — treat that the same as a failed model so Promise.any moves on
      // to another one in the batch rather than handing the user broken text.
      if (validate && !validate(parsed)) {
        console.warn(`[fallback] ${model} retornou conteúdo incompleto/cortado.`);
        throw new Error(`OpenRouter (${model}) retornou conteúdo incompleto`);
      }
      console.warn(`[fallback] Gemini indisponível, resposta gerada via OpenRouter (${model}).`);
      return parsed;
    } catch (e: any) {
      if (!(e instanceof Error && e.message.startsWith('OpenRouter ('))) {
        console.warn(`[fallback] ${model} falhou: ${e?.name || ''} ${e?.message || e}`);
      }
      throw e;
    }
  });
};

// Several free provider routes reject JSON Schema constrained decoding with
// HTTP 400. Use widely supported JSON mode, include the schema in the prompt,
// and validate parsed output in the app instead.
const addJsonSchemaInstructions = (messages: { role: string; content: string }[], schema: any, name: string) => {
  const output = messages.map((message) => ({ ...message }));
  const schemaInstruction = `\n\nReturn only one valid JSON object, with no Markdown or extra text. Match this JSON schema exactly (${name}):\n${JSON.stringify(schema)}`;
  const lastUser = [...output].reverse().find((message) => message.role === 'user');
  if (lastUser) lastUser.content += schemaInstruction;
  return output;
};

const callOpenRouterText = async (systemInstruction: string | undefined, messages: { role: string, content: string }[], temperature = 0.6): Promise<string> => {
  return raceOpenRouterModels(async (model, raceSignal) => {
    try {
      const res = await aiProxyFetch('openrouter', {
        body: JSON.stringify({
          model,
          messages: [...(systemInstruction ? [{ role: 'system', content: systemInstruction }] : []), ...messages],
          reasoning: { enabled: false },
          temperature,
          max_tokens: 8000,
        }),
        signal: combineAbortSignals(raceSignal, AbortSignal.timeout(OPENROUTER_PER_MODEL_TIMEOUT_MS)),
      });
      if (!res.ok) { console.warn(`[fallback] ${model} falhou: HTTP ${res.status}`); throw new Error(`OpenRouter (${model}) HTTP ${res.status}`); }
      const data = await res.json();
      const text = data?.choices?.[0]?.message?.content;
      if (!text) { console.warn(`[fallback] ${model} retornou conteúdo vazio.`); throw new Error(`OpenRouter (${model}) retornou vazio`); }
      console.warn(`[fallback] Gemini indisponível, resposta gerada via OpenRouter (${model}).`);
      return text;
    } catch (e: any) {
      if (!(e instanceof Error && e.message.startsWith('OpenRouter ('))) {
        console.warn(`[fallback] ${model} falhou: ${e?.name || ''} ${e?.message || e}`);
      }
      throw e;
    }
  });
};

// Groq-specific fallback: the backup model handles model-specific errors, but
// a provider-level 429 stops immediately because both models share the quota.
const callGroqModel = async (model: string, body: Record<string, any>, timeoutMs = GROQ_TIMEOUT_MS): Promise<string> => {
  const res = await aiProxyFetch('groq', {
    body: JSON.stringify({ model, ...body }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    // O prazo do provedor vale mais que o nosso chute: ele entra na mensagem e vira o tempo de descanso.
    const prazo = res.headers.get('retry-after');
    console.warn(`[groq] ${model} falhou: HTTP ${res.status}${prazo ? ` (retry-after ${prazo}s)` : ''}`);
    throw new Error(`Groq (${model}) HTTP ${res.status}${prazo ? ` retry-after ${prazo}s` : ''}`);
  }
  const data = await res.json();
  const text = data?.choices?.[0]?.message?.content;
  if (!text) { console.warn(`[groq] ${model} retornou conteúdo vazio.`); throw new Error(`Groq (${model}) retornou vazio`); }
  return text;
};

const callGroqJson = async (systemInstruction: string | undefined, userPrompt: string, schema: any, schemaName: string, validate?: (parsed: any) => boolean, maxTokens = 24000): Promise<any> => {
  let lastError: any;
  for (const model of GROQ_MODELS) {
    try {
      const text = await callGroqModel(model, {
        messages: addJsonSchemaInstructions([
          ...(systemInstruction ? [{ role: 'system', content: systemInstruction }] : []),
          { role: 'user', content: userPrompt },
        ], schema, schemaName),
        // JSON mode is supported across both configured Groq models; the
        // complete schema is in the prompt and the app validates the result.
        response_format: { type: 'json_object' },
        include_reasoning: false,
        temperature: 0.3,
        max_completion_tokens: Math.min(Math.max(maxTokens, 256), 24000),
      });
      const parsed = safeAIJsonParse(text);
      if (validate && !validate(parsed)) {
        console.warn(`[groq] ${model} retornou conteúdo incompleto/cortado.`);
        throw new Error(`Groq (${model}) retornou conteúdo incompleto`);
      }
      console.warn(`[fallback] Gemini indisponível, resposta gerada via Groq (${model}).`);
      return parsed;
    } catch (e: any) {
      if (!(e instanceof Error && e.message.startsWith('Groq ('))) {
        console.warn(`[groq] ${model} falhou: ${e?.name || ''} ${e?.message || e}`);
      }
      lastError = e;
      if (isRateLimitError(e)) break;
    }
  }
  throw lastError || new Error('Groq indisponível.');
};

const callGroqText = async (systemInstruction: string | undefined, messages: { role: string, content: string }[], temperature = 0.6): Promise<string> => {
  let lastError: any;
  for (const model of GROQ_MODELS) {
    try {
      const text = await callGroqModel(model, {
        messages: [...(systemInstruction ? [{ role: 'system', content: systemInstruction }] : []), ...messages],
        include_reasoning: false,
        temperature,
        max_completion_tokens: 8000,
      });
      console.warn(`[fallback] Gemini indisponível, resposta gerada via Groq (${model}).`);
      return text;
    } catch (e: any) {
      if (!(e instanceof Error && e.message.startsWith('Groq ('))) {
        console.warn(`[groq] ${model} falhou: ${e?.name || ''} ${e?.message || e}`);
      }
      lastError = e;
      if (isRateLimitError(e)) break;
    }
  }
  throw lastError || new Error('Groq indisponível.');
};

// Used when Gemini failed (or returned unusable output): every configured
// provider except Gemini is tried in priority order (chosen one first, then
// Groq → OpenRouter → FreeLLMAPI).
// Um provedor simples que fala o formato da OpenAI pelo nosso /api/ai: serve
// tanto para a IA da Cloudflare quanto para o Gemini. Percorre os modelos em
// ordem e para no primeiro que responder.
const callProxyModels = async (
  provider: 'cloudflare' | 'google',
  models: string[],
  corpo: (model: string) => Record<string, any>,
  timeoutMs: number,
): Promise<string> => {
  let lastError: any;
  for (const model of models) {
    try {
      const res = await aiProxyFetch(provider, {
        body: JSON.stringify(corpo(model)),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) throw new Error(`${provider} (${model}) HTTP ${res.status}`);
      const data = await res.json();
      const text = data?.choices?.[0]?.message?.content;
      if (!text) throw new Error(`${provider} (${model}) retornou vazio`);
      return text;
    } catch (e: any) {
      console.warn(`[${provider}] ${model} falhou: ${e?.name || ''} ${e?.message || e}`);
      lastError = e;
      // 503 = provedor nem configurado no servidor; nao adianta tentar os outros modelos.
      if (/HTTP 503/.test(String(e?.message)) || isRateLimitError(e)) break;
    }
  }
  throw lastError || new Error(`${provider} indisponivel.`);
};

const callProxyJson = async (
  provider: 'cloudflare' | 'google',
  models: string[],
  systemInstruction: string | undefined,
  userPrompt: string,
  schema: any,
  schemaName: string,
  validate?: (parsed: any) => boolean,
  maxTokens = 24000,
): Promise<any> => {
  const text = await callProxyModels(provider, models, (model) => ({
    model,
    messages: addJsonSchemaInstructions([
      ...(systemInstruction ? [{ role: 'system', content: systemInstruction }] : []),
      { role: 'user', content: userPrompt },
    ], schema, schemaName),
    response_format: { type: 'json_object' },
    temperature: 0.3,
    max_tokens: Math.min(Math.max(maxTokens, 256), 24000),
  }), 30000);
  const parsed = safeAIJsonParse(text);
  if (validate && !validate(parsed)) throw new Error(`${provider} retornou conteudo incompleto`);
  return parsed;
};

const callProxyText = async (
  provider: 'cloudflare' | 'google',
  models: string[],
  systemInstruction: string | undefined,
  messages: { role: string, content: string }[],
  temperature = 0.6,
): Promise<string> => callProxyModels(provider, models, (model) => ({
  model,
  messages: [...(systemInstruction ? [{ role: 'system', content: systemInstruction }] : []), ...messages],
  temperature,
  max_tokens: 8000,
}), 30000);

const tryJsonFallbacks = async (systemInstruction: string | undefined, userPrompt: string, schema: any, schemaName: string, validate?: (parsed: any) => boolean, maxTokens = 24000): Promise<any> => {
  let lastError: any;
  await carregarStatusDosProvedores();
  for (const providerId of getProviderOrder()) {
    if (providerId === 'gemini' || !isProviderConfigured(providerId)) continue;
    try {
      if (providerId === 'groq') return await callGroqJson(systemInstruction, userPrompt, schema, schemaName, validate, maxTokens);
      if (providerId === 'cloudflare') return await callProxyJson('cloudflare', CLOUDFLARE_MODELS, systemInstruction, userPrompt, schema, schemaName, validate, maxTokens);
      if (providerId === 'google') return await callProxyJson('google', GOOGLE_MODELS, systemInstruction, userPrompt, schema, schemaName, validate, maxTokens);
      if (providerId === 'openrouter') return await callOpenRouterJson(systemInstruction, userPrompt, schema, schemaName, validate, maxTokens);
      return await callFreeLLMAPIJson(systemInstruction, userPrompt, schema, schemaName, validate, maxTokens);
    } catch (e) {
      if (e instanceof CotaDoAppError) throw e; // cota do app: trocar de provedor não adianta
      coolDownProviderAfterFailure(providerId, e);
      lastError = e;
      console.warn(`[fallback] ${providerId} falhou, tentando o próximo provedor:`, e);
    }
  }
  throw lastError || new Error('Nenhum fallback de IA disponível.');
};

const tryTextFallbacks = async (systemInstruction: string | undefined, messages: { role: string, content: string }[], temperature = 0.6): Promise<string> => {
  let lastError: any;
  await carregarStatusDosProvedores();
  for (const providerId of getProviderOrder()) {
    if (providerId === 'gemini' || !isProviderConfigured(providerId)) continue;
    try {
      if (providerId === 'groq') return await callGroqText(systemInstruction, messages, temperature);
      if (providerId === 'cloudflare') return await callProxyText('cloudflare', CLOUDFLARE_MODELS, systemInstruction, messages, temperature);
      if (providerId === 'google') return await callProxyText('google', GOOGLE_MODELS, systemInstruction, messages, temperature);
      if (providerId === 'openrouter') return await callOpenRouterText(systemInstruction, messages, temperature);
      return await callFreeLLMAPIText(systemInstruction, messages, temperature);
    } catch (e) {
      if (e instanceof CotaDoAppError) throw e; // cota do app: trocar de provedor não adianta
      coolDownProviderAfterFailure(providerId, e);
      lastError = e;
      console.warn(`[fallback] ${providerId} falhou, tentando o próximo provedor:`, e);
    }
  }
  throw lastError || new Error('Nenhum fallback de IA disponível.');
};

// Utility to get current date/time context for AI
const getTimeContext = () => {
  const now = new Date();
  return `Contexto Temporal Atual: hoje é ${now.toLocaleDateString('pt-BR', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}. Horário: ${now.toLocaleTimeString('pt-BR')}.`;
};

const requestStudyContent = async (topic: string, technique: string, numQuestions: number, profile: StudyProfile, explanationStyle: ExplanationStyle) => {
  const profileContext = profile === 'CONCURSO' 
    ? "Foco em concurso público: linguagem técnica e objetiva, com a precisão que a banca cobra. Só cite número de lei, decreto, emenda ou artigo se tiver certeza — na dúvida, explique sem citar: citação errada reprova. Não fale sobre editais, requisitos de inscrição ou credenciamento: isso não é conteúdo de estudo."
    : profile === 'FACULDADE'
    ? "Foco em disciplinas acadêmicas e ensino superior/graduação, conceitos complexos explicados com profundidade científica e rigor acadêmico."
    : "Foco em ENEM e grandes vestibulares. Linguagem didática.";

  const studyContentPrompt = `${getTimeContext()}
      ${numQuestions > 0
        ? `Gere um simulado de estudo sobre "${topic}". Especialmente, gere exatamente ${numQuestions} questões no quiz.`
        : `Gere um material de estudo sobre "${topic}". NÃO gere questões: o campo "quiz" deve vir como lista vazia.`}
      ${profileContext}
      Técnica de Estudo: ${technique}.

      INSTRUÇÕES PARA O MAPEAMENTO DA LÓGICA DAS QUESTÕES: ${explanationStyle}

      REQUISITOS (SEJA ULTRA-CONCISO PARA VELOCIDADE):
      1. executiveSummary: Uma síntese estruturada do tema.
      2. deepDive: Uma análise técnica sobre o ponto central do tema.
      3. explorationMenu: 3 tópicos específicos para o usuário escolher explorar depois.
      ${numQuestions > 0 ? '4. quiz: Em cada questão, no campo "explanation", siga o estilo acima.' : '4. quiz: deixe vazio ([]).'}

      5. memoryHint (BIZU DE MEMÓRIA): Gatilho de IMPACTO MÁXIMO para TDAH.
         - Use mnemônicos inesquecíveis ou analogias visuais absurdas.
         - Dê uma regra de bolso definitiva para o usuário nunca mais hesitar.
         - Foque em clareza absoluta e simplicidade radical na decodificação do tema.

      6. flashcards: Gere cards que facilitem a memorização ativa.
         - A "answer" deve ser direta, mas pode incluir um pequeno mnemônico entre parênteses para temas complexos.

      Não use emojis excessivos. Use formatação em negrito para termos-chave. Use cabeçalhos Markdown (###) para organizar as seções da explicação. Profundidade 10/10. Foco total em aprovação de elite.

      ESTRUTURA JSON:
      {
        "executiveSummary": "string",
        "deepDive": "string",
        "comparison": {
          "leftConcept": "string",
          "rightConcept": "string",
          "leftData": { "desc": "string", "example": "string" },
          "rightData": { "desc": "string", "example": "string" }
        },
        "explorationMenu": [{"topic": "string", "description": "string"}],
        "quiz": [{"question": "string", "options": ["string"], "correctAnswer": number, "explanation": "string", "memoryHint": "string"}],
        "flashcards": [{"question": "string", "answer": "string"}]
      }`;

  const studyContentSchema = {
    type: Type.OBJECT,
    properties: {
      executiveSummary: { type: Type.STRING },
      deepDive: { type: Type.STRING },
      comparison: {
        type: Type.OBJECT,
        properties: {
          leftConcept: { type: Type.STRING },
          rightConcept: { type: Type.STRING },
          leftData: {
            type: Type.OBJECT,
            properties: { desc: { type: Type.STRING }, example: { type: Type.STRING } },
            required: ["desc", "example"]
          },
          rightData: {
            type: Type.OBJECT,
            properties: { desc: { type: Type.STRING }, example: { type: Type.STRING } },
            required: ["desc", "example"]
          }
        },
        required: ["leftConcept", "rightConcept", "leftData", "rightData"]
      },
      explorationMenu: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            topic: { type: Type.STRING },
            description: { type: Type.STRING }
          },
          required: ["topic", "description"]
        }
      },
      quiz: {
        type: Type.ARRAY,
        minItems: numQuestions,
        maxItems: numQuestions || 0,
        items: {
          type: Type.OBJECT,
          properties: {
            question: { type: Type.STRING },
            options: { type: Type.ARRAY, items: { type: Type.STRING } },
            correctAnswer: { type: Type.INTEGER },
            explanation: { type: Type.STRING },
            memoryHint: { type: Type.STRING }
          },
          required: ["question", "options", "correctAnswer", "explanation", "memoryHint"]
        }
      },
      flashcards: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: { question: { type: Type.STRING }, answer: { type: Type.STRING }, explanation: { type: Type.STRING } },
          required: ["question", "answer", "explanation"]
        }
      }
    },
    required: ["executiveSummary", "deepDive", "comparison", "explorationMenu", "quiz", "flashcards"]
  };

  try {
    const response = await generateContentWithRetry({
      model: DEFAULT_MODEL,
      contents: studyContentPrompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: studyContentSchema
      }
    });

    const text = response.text;
    if (text) {
      return safeAIJsonParse(text);
    }
    throw new AIError("Resposta vazia da IA.");
  } catch (error) {
    if (shouldTryProviderFallbacks(error)) {
      try {
        return await tryJsonFallbacks(undefined, studyContentPrompt, toJsonSchema(studyContentSchema), 'study_content');
      } catch (fallbackError) {
        console.error('Fallback OpenRouter também falhou em generateStudyContent:', fallbackError);
        return handleAIError(fallbackError);
      }
    }
    return handleAIError(error);
  }
};

const requestExamQuestions = async (topic: string, numQuestions: number, profile: StudyProfile, banca: string | undefined, explanationStyle: ExplanationStyle, questionProfileStyle: string, extraInstructions: string, deepReasoning = false) => {
  const profileStyle = profile === 'CONCURSO'
    ? "estilo Concursos Públicos de alto nível (FCC/CESPE/FGV), complexas, baseadas em doutrina, jurisprudência e lei seca."
    : profile === 'FACULDADE'
    ? "estilo Provas Universitárias / Ensino Superior, com foco em raciocínio crítico acadêmico, teorias científicas e aplicação prática de conceitos de graduação."
    : "estilo ENEM/FUVEST, baseadas em interpretação, contextualização e conceitos fundamentais.";

  const profileInstruction = questionProfileStyle ? `\nPERFIL ADICIONAL DAS QUESTÕES: ${questionProfileStyle}` : "";
  const bancaInstruction = banca ? ` A banca examinadora solicitada é a "${banca}". Siga rigorosamente o padrão de cobrança, a linguagem e os temas recorrentes dessa banca específica.` : "";

  const examQuestionsPrompt = `${getTimeContext()}
      Gere um simulado de exatamente ${numQuestions} questões ${profileStyle} sobre "${topic}".${bancaInstruction} As questões devem ser de múltipla escolha (A a E).
      ${profileInstruction}
      Não use emojis. Seja claro e direto, sem omitir etapas necessárias ao entendimento.
      ${extraInstructions}

      INSTRUÇÃO PARA O MAPEAMENTO DA LÓGICA DAS QUESTÕES ("explanation"):
      ${explanationStyle}

      Produza uma explicação didática em Markdown, seguindo o estilo escolhido:
      - Divida o campo explanation em três partes, nesta ordem, usando exatamente os marcadores **Regra:**, **Resposta correta:** e **Alternativas incorretas:**. Escreva o conteúdo após cada marcador.
      - Na regra, explique em linguagem simples o conceito necessário e, quando relevante, seu limite ou condição. Evite apenas repetir a alternativa correta.
      - Na resposta correta, conecte um detalhe do enunciado à regra e mostre como isso leva à resposta; em cálculos, mostre os passos e as unidades essenciais.
      - Para cada alternativa incorreta, identifique-a por uma expressão do seu conteúdo e explique qual detalhe está errado e qual seria a regra correta. Agrupe apenas erros realmente iguais. Nunca use letras ou posições, pois as opções podem ser embaralhadas.
      - Use frases curtas, termos acessíveis e parágrafos ou listas breves. Defina termos técnicos indispensáveis. Quando útil e sustentado pela fonte, destaque uma confusão comum ou um exemplo simples; não invente fatos para preencher a explicação.
      - Seja fiel às fontes fornecidas. Não invente fundamento legal, citações ou fatos; se algo não puder ser sustentado, não o afirme.

      A Dica de Memorização ("memoryHint") DEVE ser um "Bizu de Elite" para TDAH:
      - Use gatilhos visuais, mnemônicos absurdos ou analogias impactantes.
      - Resuma a ideia central sem substituir a explicação nem apresentar uma regra com exceções como absoluta.`;

  const examQuestionsJsonSchema = {
    type: 'object',
    properties: {
      questions: {
        type: 'array',
        minItems: numQuestions,
        maxItems: numQuestions,
        items: {
          type: 'object',
          properties: {
            question: { type: 'string' },
            options: { type: 'array', items: { type: 'string' }, minItems: 5, maxItems: 5 },
            correctAnswer: { type: 'integer' },
            explanation: { type: 'string' },
            memoryHint: { type: 'string' },
          },
          required: ['question', 'options', 'correctAnswer', 'explanation', 'memoryHint'],
        },
      },
    },
    required: ['questions'],
  };
  // GPT-OSS reasons before writing the JSON and both count toward the completion budget, so precise runs get extra room.
  const maxQuestionOutputTokens = Math.min(7500, Math.max(3000, numQuestions * 750)) + (deepReasoning ? 3000 : 0);
  const isValidQuestionPayload = (value: any): boolean =>
    Array.isArray(value?.questions) && value.questions.length > 0 && value.questions.every((question: any) =>
      typeof question?.question === 'string' && question.question.trim().length > 0 &&
      Array.isArray(question?.options) && question.options.length === 5 &&
      question.options.every((option: any) => typeof option === 'string' && option.trim().length > 0) &&
      Number.isInteger(question?.correctAnswer) && question.correctAnswer >= 0 && question.correctAnswer < 5 &&
      typeof question?.explanation === 'string' && question.explanation.trim().length > 0 &&
      typeof question?.memoryHint === 'string' && question.memoryHint.trim().length > 0,
    );

  try {
    const response = await generateContentWithRetry({
      model: DEFAULT_MODEL,
      contents: examQuestionsPrompt,
      config: {
        responseMimeType: "application/json",
        maxOutputTokens: maxQuestionOutputTokens,
        ...(deepReasoning ? { preciseContent: true, temperature: 0.3 } : {}),
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            questions: {
              type: Type.ARRAY,
              minItems: numQuestions,
              maxItems: numQuestions,
              items: {
                type: Type.OBJECT,
                properties: {
                  question: { type: Type.STRING },
                  options: { type: Type.ARRAY, items: { type: Type.STRING }, minItems: 5, maxItems: 5 },
                  correctAnswer: { type: Type.INTEGER },
                  explanation: { type: Type.STRING },
                  memoryHint: { type: Type.STRING }
                },
                required: ["question", "options", "correctAnswer", "explanation", "memoryHint"]
              }
            }
          },
          required: ["questions"]
        }
      }
    });
    return safeAIJsonParse(response.text);
  } catch (error) {
    if (shouldTryProviderFallbacks(error)) {
      try {
        return await tryJsonFallbacks(undefined, examQuestionsPrompt, examQuestionsJsonSchema, 'exam_questions', isValidQuestionPayload, maxQuestionOutputTokens);
      } catch (fallbackError) {
        console.error('Fallback OpenRouter também falhou em generateExamQuestions:', fallbackError);
        return handleAIError(fallbackError);
      }
    }
    return handleAIError(error);
  }
};


// Public entry point: grounds questions in reference text, checks the answer with reversed choices, reviews every
// explanation claim, and regenerates rejected questions. Unverified output is never released.
const judgeJson = async (prompt: string, schema: any, name: string): Promise<any> => {
  try {
    const response = await generateContentWithRetry({
      model: DEFAULT_MODEL,
      contents: prompt,
      // Small output budget: the judge only returns a short verdict per question, and a large max_tokens
      // makes Groq's free tier reject the request for exceeding its per-minute limit.
      config: { responseMimeType: 'application/json', responseSchema: schema, temperature: 0, maxOutputTokens: 2500 },
    });
    return safeAIJsonParse(response.text);
  } catch (error) {
    if (shouldTryProviderFallbacks(error)) return tryJsonFallbacks(undefined, prompt, toJsonSchema(schema), name, undefined, 2500);
    throw error;
  }
};


// "Estudar com IA": the lesson stays available if quiz validation fails, but unverified quiz items are removed.
const generateStudyContentBase = async (topic: string, technique: string, numQuestions: number, profile: StudyProfile = 'VESTIBULAR', explanationStyle: ExplanationStyle = 'Explique de forma técnica e objetiva com mapeamento lógico passo a passo.') => {
  const content = await requestStudyContent(topic, technique, numQuestions, profile, explanationStyle);
  // numQuestions 0 = aula só de teoria. A IA às vezes manda questões mesmo
  // instruída a não mandar; descartamos aqui, antes de qualquer conferência.
  if (numQuestions <= 0) return { ...content, quiz: [], quizVerificationNotice: undefined };
  if (!Array.isArray(content?.quiz) || content.quiz.length === 0) return content;
  try {
    const lengths = content.quiz.map((q: any) => (Array.isArray(q?.options) ? q.options.length : 0));
    const optionCount = [4, 5].sort((x, y) => lengths.filter((n: number) => n === y).length - lengths.filter((n: number) => n === x).length)[0];
    let useOriginal = true;
    const { questions, report } = await buildVerifiedQuestions({
      topic,
      count: numQuestions,
      optionCount,
      Type,
      judge: (prompt, schema, name) => judgeJson(prompt, schema, name),
      generate: async (count, extra) => {
        if (useOriginal) { useOriginal = false; return content.quiz; }
        return requestExamQuestions(topic, count, profile, undefined, explanationStyle, '', extra);
      },
    });
    console.info('[quiz] auditoria:', report);
    return questions.length > 0
      ? { ...content, quiz: questions, quizVerificationNotice: undefined }
      : {
          ...content,
          quiz: [],
          quizVerificationNotice: report.sources.length === 0
            ? 'As questões foram omitidas porque não encontrei uma fonte confiável para conferir esse assunto. Tente especificar melhor o tema.'
            : report.judgeAvailable === false
              // A conferência independente não respondeu: o problema é nossa
              // verificação, não as questões. Dizer que o gabarito foi reprovado
              // manda o estudante trocar de tema sem motivo.
              ? 'As questões ficaram de fora porque a conferência independente não respondeu agora. O resumo acima está completo; toque em "Nova pesquisa" para tentar as questões de novo.'
              : 'As questões foram omitidas porque o gabarito e a explicação não passaram pela conferência. Tente novamente ou escolha outro tema.',
        };
  } catch (error) {
    console.warn('[quiz] verificação indisponível; questões não exibidas.', error);
    return {
      ...content,
      quiz: [],
      quizVerificationNotice: 'As questões foram omitidas porque não foi possível conferir o gabarito e a explicação. Tente novamente em instantes.',
    };
  }
};

export const generateExamQuestions = async (topic: string, numQuestions: number, profile: StudyProfile = 'VESTIBULAR', banca?: string, explanationStyle: ExplanationStyle = 'Seja técnico e objetivo na explicação.', questionProfileStyle: string = '') => {
  try {
    const { questions, report } = await buildVerifiedQuestions({
      topic,
      count: numQuestions,
      Type,
      judge: (prompt, schema, name) => judgeJson(prompt, schema, name),
      generate: (count, extra) => requestExamQuestions(topic, count, profile, banca, explanationStyle, questionProfileStyle, extra),
    });
    console.info('[questoes] auditoria:', report);
    if (questions.length === 0) {
      const message = report.sources.length === 0
        ? 'Não encontrei uma fonte confiável para verificar esse assunto. Especifique melhor o tema ou tente novamente.'
        : report.judgeAvailable
          ? 'As questões geradas não passaram pela conferência de resposta e explicação. Tente outro recorte do assunto.'
          : 'Não foi possível concluir a conferência independente agora. Nenhuma questão foi liberada; tente novamente em instantes.';
      throw new AIError(message);
    }
    return { questions };
  } catch (error) {
    return handleAIError(error);
  }
};

// Fast path, like the app worked before the quality layer: one model call, questions shown right away with a
// "checking" badge. verifyExamQuestions then runs the same checks as generateExamQuestions on this exact batch
// and updates each badge, so the student is never left waiting on (or blocked by) the verification.
// The law lookup matches article text by topic words, so qualifiers ("furto qualificado", "homicídio culposo")
// can make it miss the article and fall back to an encyclopedia page. Retry without them before giving up on the law.
const LEGAL_QUALIFIERS = /\b(qualificad[oa]s?|privilegiad[oa]s?|majorad[oa]s?|circunstanciad[oa]s?|simples|culpos[oa]s?|dolos[oa]s?|tentad[oa]s?|consumad[oa]s?|agravad[oa]s?|atenuad[oa]s?|impropri[oa]s?|propri[oa]s?|formas?|modalidades?|tipos?|especies?|espécies?|hipóteses?|causas? de aumento( de pena)?)\b/gi;
const simplifyLegalTopic = (topic: string) => topic.replace(LEGAL_QUALIFIERS, ' ').replace(/\s+/g, ' ').replace(/\s+([:,.])/g, '$1').trim();
// Same split as questionQuality's lookup ("Direito Penal: furto qualificado" -> subject + topic).
const splitQuestionTopic = (topic: string): [string, string] => {
  const match = topic.match(/^(.{3,60}?)\s*(?::|\s-\s|–)\s*(.+)$/);
  return match ? [match[1].trim(), match[2].trim()] : [topic.trim(), topic.trim()];
};
const lawSourceFor = async (topic: string) => {
  const [subject, rest] = splitQuestionTopic(topic);
  return fetchLegalSourceForQuestions(subject, rest).catch(() => null);
};
// Try the (fast, local) law lookup for the topic and for its simplified form before the slower encyclopedia
// lookup, and report which topic found the text so the background check uses the same one.
// The Vade Mecum only has the Código Penal and the Constituição, so the loose lookup can return an article that
// merely mentions one topic word ("licitação" -> CF art. 175 on concessions). Grounding on it pulled whole question
// sets off topic, so a law source is used only when its text contains every word of the specific topic.
const lawCoversTopic = (law: TopicSource, topic: string): boolean => {
  const fold = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const specific = topic.includes(':') ? topic.split(':').slice(1).join(':') : topic;
  const words = fold(specific).split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4 && !/^(sobre|para|entre|como|direito|artigo|artigos|lei|leis|nocoes|conceito|conceitos|tema|assunto)$/.test(w))
    .map((w) => w.slice(0, Math.max(4, w.length - 2))); // light stem: modalidades -> modalida
  if (words.length === 0) return true;
  const text = fold([law.text, ...(law.laws ?? []).map((l) => l.text)].join(' '));
  return words.every((w) => text.includes(w));
};

const resolveQuestionSources = async (topic: string): Promise<{ topic: string; sources: TopicSource[] }> => {
  const law = await lawSourceFor(topic);
  if (law && lawCoversTopic(law, topic)) return { topic, sources: [law] };
  const simplified = simplifyLegalTopic(topic);
  if (simplified && simplified !== topic.trim()) {
    const simplifiedLaw = await lawSourceFor(simplified);
    if (simplifiedLaw && lawCoversTopic(simplifiedLaw, simplified)) return { topic: simplified, sources: [simplifiedLaw] };
  }
  return { topic, sources: await gatherQuestionSources(topic).catch(() => []) };
};
const findQuestionSources = async (topic: string) => (await resolveQuestionSources(topic)).sources;
const sourceTopicFor = async (topic: string) => (await resolveQuestionSources(topic)).topic;

const shuffleOptions = <Q extends { options: string[]; correctAnswer: number }>(q: Q): Q => {
  const order = q.options.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return { ...q, options: order.map((i) => q.options[i]), correctAnswer: order.indexOf(q.correctAnswer) };
};

// Real commented questions of the topic (functions/api/questoes-comentadas.ts): used before anything is generated.
const fetchBankQuestions = async (topic: string, count: number): Promise<QuizQuestion[]> => {
  try {
    const response = await fetch('/api/questoes-comentadas', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ topic, count }), signal: AbortSignal.timeout(15000) });
    if (!response.ok) return [];
    const data = await response.json();
    return questoesUsaveis(Array.isArray(data?.questions) ? data.questions : [], 'banco').slice(0, count);
  } catch (error) {
    console.warn('[questoes] banco de questões indisponível:', error);
    return [];
  }
};

// Questions built on the server from FC Concursos flashcards of the topic (functions/api/flashcard-questions.ts):
// question and commented answer come from the card, the AI only adds the wrong options. Empty when the topic has
// no cards or the server cannot answer, so the normal generation covers everything.
const fetchFlashcardQuestions = async (topic: string, count: number): Promise<QuizQuestion[]> => {
  if (!canUseAIProxy()) return [];
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const token = await tokenDoAluno();
    if (token) headers.Authorization = `Bearer ${token}`;
    const response = await fetch('/api/flashcard-questions', { method: 'POST', headers, body: JSON.stringify({ topic, count }), signal: AbortSignal.timeout(60000) });
    if (!response.ok) return [];
    const data = await response.json();
    return questoesUsaveis(Array.isArray(data?.questions) ? data.questions : [], 'flashcards').slice(0, count);
  } catch (error) {
    console.warn('[questoes] flashcards indisponíveis:', error);
    return [];
  }
};

export const generateExamQuestionsFast = async (topic: string, numQuestions: number, profile: StudyProfile = 'VESTIBULAR', banca?: string, explanationStyle: ExplanationStyle = 'Seja técnico e objetivo na explicação.', questionProfileStyle: string = '') => withFontes(topic, async () => {
  try {
    const fromBank = await fetchBankQuestions(topic, numQuestions);
    const fromCards = fromBank.length >= numQuestions ? [] : await fetchFlashcardQuestions(topic, numQuestions - fromBank.length);
    if (fromBank.length > 0) console.info(`[questoes] ${fromBank.length} questão(ões) do banco para "${topic}"`);
    if (fromCards.length > 0) console.info(`[questoes] ${fromCards.length} questão(ões) de flashcards para "${topic}"`);
    const fromCardsChecked = [...fromBank, ...fromCards].map((q) => ({ ...q, verification: { status: 'checking' as const } }));
    if (fromCardsChecked.length >= numQuestions) return { questions: fromCardsChecked };
    numQuestions -= fromCardsChecked.length;
    // Ground the single call in the official text (Vade Mecum / encyclopedia) like the verified path does. The lookup
    // is local and fast; if it finds nothing, the rules still forbid invented articles, súmulas and jurisprudence.
    const sources = await Promise.race([
      findQuestionSources(topic),
      new Promise<[]>((resolve) => setTimeout(() => resolve([]), 8000)),
    ]);
    // The app shuffles the options afterwards, so the explanation must not depend on letters or positions.
    const rules = questionGenerationRules(sources, [], doctrineNotes(topic)) + `
      - Na explicação, refira-se às alternativas pelo conteúdo, nunca pela letra (A, B, C...) nem pela posição ("a primeira", "a última").
      - Todas as questões devem ser sobre o tema pedido: "${topic}". Não troque o tema por outro assunto que apareça nas fontes.
      - Trate o tema pela ótica da matéria indicada antes dos dois-pontos (ex.: "poder de polícia" em Direito Administrativo é conceito, atributos, ciclo, limites e delegação, não a cobrança de taxas). Se uma fonte citar o tema só de passagem dentro de outra matéria, não monte questões sobre essa outra matéria.
      - Cada enunciado e explicação deve se sustentar sozinho: nunca escreva "segundo as fontes", "de acordo com as fontes", "conforme o texto de apoio", "segundo o material" ou expressões parecidas. Cite a norma pelo nome (ex.: "art. 37 da CF") quando for o caso.`;
    const raw = await requestExamQuestions(topic, numQuestions, profile, banca, explanationStyle, questionProfileStyle, rules, true);
    const list: any[] = (Array.isArray(raw) ? raw : raw?.questions) ?? [];
    // Models put the right answer first most of the time; asking them to spread the key made the content worse,
    // so the app shuffles the options itself and remaps the answer key.
    let recebidas = list.length;
    let usable = questoesUsaveis(list, 'geração').slice(0, numQuestions);
    // Discarded questions (repeated options, bad key) are replaced with one extra call for just the missing ones.
    // A condição exigia `usable.length > 0`, então o caso em que o lote inteiro era descartado — o mais comum,
    // porque o modelo erra o formato do lote todo de uma vez — era justamente o que não ganhava segunda chance:
    // o aluno perdia o tema, a banca e a configuração que tinha digitado e recomeçava do zero.
    if (usable.length < numQuestions) {
      try {
        const more = await requestExamQuestions(topic, numQuestions - usable.length, profile, banca, explanationStyle, questionProfileStyle, rules, true);
        const extra: any[] = (Array.isArray(more) ? more : more?.questions) ?? [];
        recebidas += extra.length;
        usable = [...usable, ...questoesUsaveis(extra, 'reposição')].slice(0, numQuestions);
      } catch (error) {
        console.warn('[questoes] reposição de questões descartadas falhou', error);
      }
    }
    const questions = usable.map((q) => ({ ...shuffleOptions(q), verification: { status: 'checking' as const } }));
    // Duas falhas diferentes vinham com a mesma frase: "a IA não respondeu nada" (esperar ajuda) e "veio
    // resposta, mas fora do formato" (tentar de novo ajuda). O aluno repetia a ação errada.
    if (questions.length === 0 && fromCardsChecked.length === 0) {
      throw new AIError(recebidas === 0
        ? 'A IA não respondeu nada desta vez. Aguarde alguns instantes e tente de novo.'
        : 'As questões vieram fora do formato e foram descartadas. Tentar de novo costuma resolver; se insistir, troque o recorte do assunto.');
    }
    return { questions: [...fromCardsChecked, ...questions] };
  } catch (error) {
    return handleAIError(error);
  }
});

const questionKey = (text: string) => String(text ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 120);

// Runs the existing verification (sources + independent judge + explanation review) on questions that were
// already shown. Nothing is regenerated or removed: every question comes back with a final badge, and verified
// ones also get the repaired explanation (unsupported sentences removed, "Base legal" appended).
export const verifyExamQuestions = async <T extends QuizQuestion>(topic: string, questions: T[]): Promise<T[]> => {
  const unverified = (note: string) => questions.map((q) => ({ ...q, verification: { status: 'unverified' as const, note } }));
  if (questions.length === 0) return questions;
  try {
    const counts = new Map<number, number>();
    for (const q of questions) counts.set(q.options.length, (counts.get(q.options.length) ?? 0) + 1);
    const optionCount = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
    let handedOver = false;
    // Check against the same text the questions were written from: when only the simplified topic finds the
    // law ("furto qualificado" -> CP art. 155), verify with that topic too.
    const checkTopic = await sourceTopicFor(topic);
    const { questions: checked, report } = await buildVerifiedQuestions({
      topic: checkTopic,
      count: questions.length,
      optionCount,
      Type,
      judge: (prompt, schema, name) => judgeJson(prompt, schema, name),
      // Hand over this batch once; later rounds get nothing, so rejected questions are flagged instead of replaced.
      generate: async () => {
        if (handedOver) return [];
        handedOver = true;
        return questions.map(({ question, options, correctAnswer, explanation, memoryHint }) => ({ question, options, correctAnswer, explanation, memoryHint }));
      },
    });
    console.info('[questoes] conferência em segundo plano:', report);
    const byKey = new Map(checked.map((q) => [questionKey(q.question), q]));
    return questions.map((q) => {
      const hit = byKey.get(questionKey(q.question));
      if (hit) return { ...q, explanation: hit.explanation ?? q.explanation, verification: hit.verification };
      if (report.sources.length === 0) {
        return { ...q, verification: { status: 'unverified' as const, note: 'Não encontrei uma fonte de referência para conferir este assunto.' } };
      }
      if (!report.judgeAvailable) {
        return { ...q, verification: { status: 'unverified' as const, note: 'A conferência não pôde ser concluída agora (limite dos provedores de IA).' } };
      }
      return { ...q, verification: { status: 'disputed' as const, note: 'A conferência independente discordou do gabarito ou da explicação. Confirme no seu material antes de confiar nesta questão.' } };
    });
  } catch (error) {
    console.warn('[questoes] conferência em segundo plano indisponível:', error);
    return unverified('A conferência não pôde ser concluída agora.');
  }
};

export const identifyQuestionCount = async (text: string) => {
  const countPrompt = `Analise cuidadosamente o texto abaixo e conte quantas questões de múltipla escolha (com alternativas A, B, C...) existem nele.
      Ignore blocos de explicação, comentários ou gabaritos que venham após as questões; conte apenas os enunciados das perguntas.
      Retorne APENAS um número inteiro representando o total de questões.

      Texto:
      """
      ${text.substring(0, 50000)}
      """`;
  try {
    const response = await generateContentWithRetry({
      model: LITE_MODEL,
      contents: countPrompt
    });
    const count = parseInt(response.text?.trim().replace(/[^0-9]/g, '') || "0");
    return isNaN(count) ? 0 : count;
  } catch (error) {
    if (shouldTryProviderFallbacks(error)) {
      try {
        const fallbackText = await tryTextFallbacks(undefined, [{ role: 'user', content: countPrompt }], 0.1);
        const count = parseInt(fallbackText?.trim().replace(/[^0-9]/g, '') || "0");
        return isNaN(count) ? 0 : count;
      } catch (fallbackError) {
        console.error('Fallback OpenRouter também falhou em identifyQuestionCount:', fallbackError);
      }
    }
    return 0;
  }
};

export const parsePastedQuestions = async (pastedText: string, profile: StudyProfile = 'VESTIBULAR', batchInfo?: { current: number, total: number }, pastedGabarito?: string, explanationStyle: ExplanationStyle = 'Seja técnico e objetivo na explicação.', questionProfileStyle: string = '') => {
  const profileStyle = profile === 'CONCURSO'
    ? "estilo Concursos Públicos de alto nível"
    : profile === 'FACULDADE'
    ? "estilo Provas Universitárias acadêmicas"
    : "estilo ENEM/FUVEST";

  const batchPrompt = batchInfo 
    ? `\nLOTE ATUAL: Processando parte ${batchInfo.current} de ${batchInfo.total} do documento. Extraia as questões contidas NESTE TEXTO ESPECÍFICO.`
    : "";

  const gabaritoPrompt = pastedGabarito 
    ? `\nO USUÁRIO FORNECEU UM GABARITO ADICIONAL PARA ESTAS QUESTÕES:
       """
       ${pastedGabarito}
       """
       USE ESTE GABARITO PARA IDENTIFICAR O 'correctAnswer' DE CADA QUESTÃO CORRESPONDENTE COM PRECISÃO MÁXIMA.`
    : "";

  const parsePastedPrompt = `${getTimeContext()}
      Você é um extrator de questões de ALTA PRECISÃO. O usuário colou um texto longo.
      Sua missão é extrair as questões solicitadas e transformá-las em JSON. ${batchPrompt}${gabaritoPrompt}

      REGRAS DE OURO DE PRODUÇÃO:
      - NÃO adicione nenhum preâmbulo, texto introdutório ou conclusão fora do JSON (ex: NÃO diga "Aqui está o JSON..." ou "Processamento concluído").
      - Retorne EXCLUSIVAMENTE o bloco de código JSON.
      - NÃO inclua rótulos redundantes dentro dos campos do JSON (ex: NÃO comece o 'question' com "QUESTÃO:" ou "Enunciado:"). O texto deve ser o conteúdo puro.

      IDENTIFICAÇÃO DE RESPOSTAS E EXPLICAÇÕES (CRÍTICO - PRIORIDADE MÁXIMA AO TEXTO):
      - O usuário frequentemente cola a resposta e a explicação logo abaixo de cada questão para guiar a IA.
      - BUSQUE ATENTAMENTE por padrões como: "Gabarito: A", "Resposta: B", "Alternativa correta: C", "[A]", "(B)", ou se uma alternativa estiver marcada com asteriscos, ou até mesmo apenas uma letra isolada logo após as alternativas que indique a resposta.
      - BUSQUE também por "Explicação:", "Comentário:", "Justificativa:", "Fundamentação:" ou blocos de texto explicativos que venham imediatamente após o gabarito ou as alternativas.
      - **REGRA DE OURO**: Se o texto colado indicar uma resposta ou explicação, você DEVE usá-las obrigatoriamente. Sua função aqui é de EXTRAÇÃO fiel e precisa, não de criação (a menos que a informação falte).
      - Se a resposta no texto for "A", o 'correctAnswer' DEVE ser 0. Se for "B", 1, e assim por diante.

      ESTRUTURA DE CADA QUESTÃO NO JSON:
      - question: Enunciado integral e limpo da questão.
      - options: Array com exatamente 5 alternativas. Se o original tiver menos, complete com alternativas plausíveis.
      - correctAnswer: Index 0-4 (0=A, 1=B, etc). USE O GABARITO DO TEXTO SE DISPONÍVEL.
      - explanation: A EXPLICAÇÃO FORNECIDA NO TEXTO (se disponível no texto colado logo após a questão ou no fim da lista). Se o texto original não tiver comentário, use a seguinte instrução para gerar você mesmo uma explicação técnica e estruturada rica em markdown:
      ${explanationStyle}
      Ao gerar um comentário ausente, use exatamente os marcadores **Regra:**, **Resposta correta:** e **Alternativas incorretas:**, nessa ordem. Explique a regra aplicável, por que a resposta está correta e o erro específico das demais alternativas. Identifique as alternativas pelo conteúdo, em frases curtas, sem inventar fontes ou citações. Preserve integralmente qualquer comentário fornecido pelo usuário.

      - memoryHint: Gatilho mental TDAH (mnemônico ou analogia visual) para nunca mais esquecer o conceito.

      PERFIL ADICIONAL DAS QUESTÕES:
      ${questionProfileStyle}

      TEXTO PARA ANALISAR:
      """
      ${pastedText}
      """`;

  const parsePastedJsonSchema = {
    type: 'object',
    properties: {
      questions: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            question: { type: 'string' },
            options: { type: 'array', items: { type: 'string' }, minItems: 5, maxItems: 5 },
            correctAnswer: { type: 'integer' },
            explanation: { type: 'string' },
            memoryHint: { type: 'string' },
          },
          required: ['question', 'options', 'correctAnswer', 'explanation', 'memoryHint'],
        },
      },
    },
    required: ['questions'],
  };

  try {
    const response = await generateContentWithRetry({
      model: PRO_MODEL, // Use Pro model for extraction tasks to improve precision and capacity
      contents: parsePastedPrompt,
      config: {
        responseMimeType: "application/json",
        maxOutputTokens: 25000,
        temperature: 0.1,
        topP: 0.95,
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            questions: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  question: { type: Type.STRING },
                  options: { type: Type.ARRAY, items: { type: Type.STRING }, minItems: 5, maxItems: 5 },
                  correctAnswer: { type: Type.INTEGER },
                  explanation: { type: Type.STRING },
                  memoryHint: { type: Type.STRING }
                },
                required: ["question", "options", "correctAnswer", "explanation", "memoryHint"]
              }
            }
          },
          required: ["questions"]
        }
      }
    });

    const text = response.text;
    if (text) {
      return safeAIJsonParse(text);
    }
    throw new AIError("Resposta vazia da IA.");
  } catch (error: any) {
    if (shouldTryProviderFallbacks(error)) {
      try {
        return await tryJsonFallbacks(undefined, parsePastedPrompt, parsePastedJsonSchema, 'parsed_questions');
      } catch (fallbackError) {
        console.error('Fallback OpenRouter também falhou em parsePastedQuestions:', fallbackError);
        return handleAIError(fallbackError);
      }
    }
    return handleAIError(error);
  }
};

export const chatWithFish = async (message: string, history: { role: string, parts: { text: string }[] }[], profile: StudyProfile = 'VESTIBULAR') => {
  const profileTone = profile === 'CONCURSO'
    ? "O usuário está estudando para concursos. Use referências a editais e carreira pública quando apropriado."
    : profile === 'FACULDADE'
    ? "O usuário está estudando para a faculdade/graduação escolar de nível superior. Use referências a provas de faculdade, artigos acadêmicos, TCC e rigor científico quando apropriado."
    : "O usuário está estudando para vestibulares/ENEM. Use referências a universidade e futuro acadêmico quando apropriado.";

  const fishSystemInstruction = `${getTimeContext()} Você é o 'Peixe de Estudo' do app TDAH ORA. Sua missão é ser um companheiro de estudos amigável, incentivador e direto para estudantes com TDAH. ${profileTone} Regras: 1. Explique conceitos complexos de forma visual e simples (usando analogias). 2. Seja conciso; evite blocos gigantes de texto. 3. NÃO use emojis em hipótese alguma. 4. NÃO use asteriscos (*** ou **) para formatar o texto. 5. Se o usuário disser que esqueceu algo, explique em 3 pontos rápidos. 6. Ajude com revisões relâmpago. 7. Mantenha o tom de 'estamos juntos nessa'.`;

  try {
    const response = await generateContentWithRetry({
      model: DEFAULT_MODEL,
      contents: [
        ...history,
        { role: 'user', parts: [{ text: message }] }
      ],
      config: {
        systemInstruction: fishSystemInstruction,
        temperature: 0.7,
        topP: 0.95,
        topK: 64,
      }
    });
    return response.text + " "; // Minor change to make it unique
  } catch (error) {
    if (shouldTryProviderFallbacks(error)) {
      try {
        const openRouterHistory = history.map(h => ({
          role: h.role === 'model' ? 'assistant' : 'user',
          content: h.parts.map(p => p.text).join('\n'),
        }));
        return await tryTextFallbacks(fishSystemInstruction, [...openRouterHistory, { role: 'user', content: message }], 0.7);
      } catch (fallbackError) {
        console.error('Fallback OpenRouter também falhou em chatWithFish:', fallbackError);
        return handleAIError(fallbackError);
      }
    }
    return handleAIError(error);
  }
};

export const analyzeEvocation = async (text: string, profile: StudyProfile = 'VESTIBULAR') => {
  const evocationPrompt = `${getTimeContext()}
      Analise o seguinte texto de evocação ativa de um estudante (TDAH):
      "${text}"

      TAREFAS:
      1. Identifique os pontos principais que o estudante lembrou.
      2. Identifique possíveis erros conceituais ou confusões.
      3. Dê um feedback encorajador e direto.
      4. Liste 2 pontos cruciais que ficaram de fora (se houver).

      Não use emojis. Use linguagem clara e direta.`;

  const evocationSchema = {
    type: Type.OBJECT,
    properties: {
      pointsIdentified: { type: Type.ARRAY, items: { type: Type.STRING } },
      errorsFound: { type: Type.ARRAY, items: { type: Type.STRING } },
      missedPoints: { type: Type.ARRAY, items: { type: Type.STRING } },
      feedback: { type: Type.STRING }
    },
    required: ["pointsIdentified", "errorsFound", "missedPoints", "feedback"]
  };

  try {
    const response = await generateContentWithRetry({
      model: DEFAULT_MODEL,
      contents: evocationPrompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: evocationSchema
      }
    });
    return safeAIJsonParse(response.text);
  } catch (error) {
    if (shouldTryProviderFallbacks(error)) {
      try {
        return await tryJsonFallbacks(undefined, evocationPrompt, toJsonSchema(evocationSchema), 'evocation_analysis');
      } catch (fallbackError) {
        console.error('Fallback OpenRouter também falhou em analyzeEvocation:', fallbackError);
        return handleAIError(fallbackError);
      }
    }
    return handleAIError(error);
  }
};

export const generateQuestionsFromAnalysis = async (analysis: any, profile: StudyProfile = 'VESTIBULAR') => {
  const analysisPrompt = `${getTimeContext()}
      Com base nesta análise de evocação de um estudante (TDAH):
      Pontos que lembrou: ${analysis.pointsIdentified.join(', ')}
      Erros cometidos: ${analysis.errorsFound.join(', ')}
      Pontos esquecidos: ${analysis.missedPoints.join(', ')}

      Perfil do Estudante: ${profile === 'CONCURSO' ? 'Concurso' : profile === 'FACULDADE' ? 'Universitário/Faculdade' : 'Vestibular/ENEM'}

      TAREFA:
      Gere 5 questões de múltipla escolha (A, B, C, D, E) focadas PRINCIPALMENTE nos erros cometidos e pontos esquecidos (identificados acima).
      Se o estudante não cometeu erros, gere questões sobre os pontos que ele esqueceu ou sobre o tema geral.

      ESTRUTURA OBRIGATÓRIA DA EXPLICAÇÃO ("explanation") (Use Markdown Ricamente):
      Seja EXAUSTIVO e TÉCNICO. Não seja breve. Desconstrua cada erro do estudante e de cada alternativa individualmente.
      - **CONCEITO E DEFINIÇÃO**: Natureza jurídica, distinções e fundamentos teóricos profundos.
      - **BASE LEGAL/CIENTÍFICA ATUAL**: Citações exatas e explicações da norma/teoria.
      - **POR QUE A LETRA ESTÁ CORRETA?** e **POR QUE AS OUTRAS ESTÃO ERRADAS?** (Analise cada uma individualmente).
      - **REQUISITOS/ELEMENTOS**: O que deve existir (use marcadores de forma detalhada).
      - **CLASSIFICAÇÕES/ESPÉCIES** (analise as categorias minuciosamente).
      - **PEGADINHA DE PROVA:** Destaque o ponto exato onde houve a falha de interpretação anterior.
      - **RESUMO PRA PROVA** e **DICA FINAL** (pontos de elite para não esquecer).
      - VISUAL: Negrito em termos-chave.

      A Dica de Memorização ("memoryHint") DEVE ser um gatilho mental de impacto massivo. Ensine o usuário uma forma DEFINITIVA de não errar mais essa questão. Forneça uma explicação esclarecedora combinada com mnemônicos ou recursos imaginativos potentes para que ele nunca mais esqueça o motivo pelo qual errou.

      Abuse da formatação Markdown (negrito, bullet points, quebras de linha duplas) para deixar a leitura fácil e arejada. Profundidade 10/10. Foco total em recuperação acelerada e domínio do tema.

      Retorne no formato JSON rigoroso: um objeto { "questions": [...] }, cada item com question, options (5 alternativas), correctAnswer (índice 0-4), explanation, memoryHint.`;

  try {
    const response = await generateContentWithRetry({
      model: DEFAULT_MODEL,
      contents: analysisPrompt,
    });
    if (response.text) {
      return safeAIJsonParse(response.text);
    }
    throw new AIError("Resposta vazia da IA.");
  } catch (error) {
    if (shouldTryProviderFallbacks(error)) {
      try {
        const fallbackSchema = {
          type: 'object',
          properties: {
            questions: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  question: { type: 'string' },
                  options: { type: 'array', items: { type: 'string' }, minItems: 5, maxItems: 5 },
                  correctAnswer: { type: 'integer' },
                  explanation: { type: 'string' },
                  memoryHint: { type: 'string' },
                },
                required: ['question', 'options', 'correctAnswer', 'explanation', 'memoryHint'],
              },
            },
          },
          required: ['questions'],
        };
        const result = await tryJsonFallbacks(undefined, analysisPrompt, fallbackSchema, 'recovery_questions');
        return result.questions;
      } catch (fallbackError) {
        console.error('Fallback OpenRouter também falhou em generateQuestionsFromAnalysis:', fallbackError);
        return handleAIError(fallbackError);
      }
    }
    return handleAIError(error);
  }
};

export const extractTopicsFromEdital = async (subjectName: string, rawContent: string) => {
  const editalTopicsPrompt = `Extraia APENAS os tópicos de estudo para a disciplina "${subjectName}" do texto abaixo.
      Ignore burocracias, regras de prova ou datas.
      Retorne apenas uma lista de temas didáticos (ex: 'Conjuntos Numerativos').
      Máximo 15 tópicos curtos.
      Texto: "${rawContent}"

      Retorne em JSON: { "topics": ["string"] }`;

  const editalTopicsSchema = {
    type: Type.OBJECT,
    properties: {
      topics: { type: Type.ARRAY, items: { type: Type.STRING } }
    },
    required: ["topics"]
  };

  try {
    const response = await generateContentWithRetry({
      model: DEFAULT_MODEL,
      contents: editalTopicsPrompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: editalTopicsSchema
      }
    });
    return safeAIJsonParse(response.text);
  } catch (error) {
    if (shouldTryProviderFallbacks(error)) {
      try {
        return await tryJsonFallbacks(undefined, editalTopicsPrompt, toJsonSchema(editalTopicsSchema), 'edital_topics');
      } catch (fallbackError) {
        console.error('Fallback OpenRouter também falhou em extractTopicsFromEdital:', fallbackError);
        return handleAIError(fallbackError);
      }
    }
    return handleAIError(error);
  }
};

const requestMicroThemeQuestions = async (topic: string, count: number, profile: StudyProfile, explanationStyle: ExplanationStyle, extraInstructions: string) => {
  const profileStyle = profile === 'CONCURSO'
    ? "Nível concurso: doutrina e jurisprudência. Só cite número de lei ou artigo se tiver certeza; na dúvida, explique sem citar."
    : profile === 'FACULDADE'
    ? "Foco em pesquisas acadêmicas, teorias complexas e termos específicos de nível superior universitário."
    : "Foco em conceitos fundamentais do ENEM/Vestibular.";

  const microThemePrompt = `${getTimeContext()}
      Gere uma SESSÃO DE REVISÃO ESPAÇADA POR QUESTÕES (RECALL ATIVO) sobre o tópico "${topic}".
      ${profileStyle}

      REQUISITOS:
      - ${count} Questões inéditas, de alta qualidade para testar se o aluno realmente fixou o tópico na memória de longo prazo.
      - Múltipla escolha (A a D).
      - Linguagem direta e estimulante para o cérebro atípico (TDAH).

      INSTRUÇÕES PARA O MAPEAMENTO DA LÓGICA DAS QUESTÕES: ${explanationStyle}
      - No campo "explanation", explique detalhadamente por que a alternativa correta é a certa e por que as outras são incorretas, de forma didática e técnica.

      A Dica de Memorização ("memoryHint") DEVE ser um ensinamento de ALTO IMPACTO (Bizu de Elite TDAH) que esclarece o assunto de forma definitiva e profunda. Mostre um atalho mental ou uma analogia marcante que impeça o usuário de errar questões semelhantes no futuro.

      Abuse da formatação Markdown (negrito, bullet points, quebras de linha duplas) para deixar a leitura fácil e rápida. Profundidade 10/10.

      ${extraInstructions}

      Retorne em JSON:`;

  const microThemeSchema = {
    type: Type.OBJECT,
    properties: {
      questions: {
        type: Type.ARRAY,
        minItems: count,
        maxItems: count,
        items: {
          type: Type.OBJECT,
          properties: {
            question: { type: Type.STRING },
            options: { type: Type.ARRAY, items: { type: Type.STRING } },
            correctAnswer: { type: Type.INTEGER },
            explanation: { type: Type.STRING },
            memoryHint: { type: Type.STRING }
          },
          required: ["question", "options", "correctAnswer", "explanation", "memoryHint"]
        }
      }
    },
    required: ["questions"]
  };

  try {
    const response = await generateContentWithRetry({
      model: DEFAULT_MODEL,
      contents: microThemePrompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: microThemeSchema
      }
    });
    return safeAIJsonParse(response.text);
  } catch (error) {
    if (shouldTryProviderFallbacks(error)) {
      try {
        return await tryJsonFallbacks(undefined, microThemePrompt, toJsonSchema(microThemeSchema), 'micro_theme_validation');
      } catch (fallbackError) {
        console.error('Fallback OpenRouter também falhou em generateMicroThemeValidation:', fallbackError);
        return handleAIError(fallbackError);
      }
    }
    return handleAIError(error);
  }
};

export const generateMicroThemeValidation = async (topic: string, profile: StudyProfile = 'VESTIBULAR', explanationStyle: ExplanationStyle = 'Seja técnico e objetivo na explicação.') => {
  try {
    const { questions, report } = await buildVerifiedQuestions({
      topic,
      count: 3,
      optionCount: 4,
      Type,
      judge: (prompt, schema, name) => judgeJson(prompt, schema, name),
      generate: (count, extra) => requestMicroThemeQuestions(topic, count, profile, explanationStyle, extra),
    });
    console.info('[revisao] auditoria:', report);
    if (questions.length === 0) {
      throw new AIError('Não consegui montar uma revisão confiável sobre esse assunto agora. Tente de novo em instantes.');
    }
    return { questions };
  } catch (error) {
    return handleAIError(error);
  }
};

export const explainStuckTopic = async (topic: string, profile: StudyProfile = 'VESTIBULAR') => {
  const stuckTopicPrompt = `${getTimeContext()}
      O estudante está travado no tópico "${topic}" (errou 3 vezes).
      Perfil: ${profile}.

      TAREFA:
      Explique este tema de uma forma COMPLETAMENTE NOVA e RADICALMENTE SIMPLES.
      - Use uma analogia inusitada.
      - Use bullet points.
      - Destaque o "Ponto de Confusão Comum" (onde as pessoas costumam errar).
      - Linguagem visual.

      Retorne em JSON:`;

  const stuckTopicSchema = {
    type: Type.OBJECT,
    properties: {
      newExplanation: { type: Type.STRING },
      analogy: { type: Type.STRING },
      commonMistake: { type: Type.STRING }
    },
    required: ["newExplanation", "analogy", "commonMistake"]
  };

  try {
    const response = await generateContentWithRetry({
      model: DEFAULT_MODEL,
      contents: stuckTopicPrompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: stuckTopicSchema
      }
    });
    return safeAIJsonParse(response.text);
  } catch (error) {
    if (shouldTryProviderFallbacks(error)) {
      try {
        return await tryJsonFallbacks(undefined, stuckTopicPrompt, toJsonSchema(stuckTopicSchema), 'stuck_topic_explanation');
      } catch (fallbackError) {
        console.error('Fallback OpenRouter também falhou em explainStuckTopic:', fallbackError);
        return handleAIError(fallbackError);
      }
    }
    return handleAIError(error);
  }
};

export const optimizeStudyPlan = async (
  edital: EditalConfig,
  currentSubjects: StudySubject[],
  profile: StudyProfile = 'VESTIBULAR'
) => {
  const subjectsPrompt = edital.subjects.map(s => `- ${s.name} (ID: ${s.id}, Peso atual: ${currentSubjects.find(cs => cs.editalSubjectId === s.id)?.weight || 1})`).join('\n');
  const profileLabel = profile === 'CONCURSO' 
    ? 'Concursos de Elite' 
    : profile === 'FACULDADE' 
    ? 'Provas de Faculdade e Ensino Superior' 
    : 'Vestibular e ENEM';

  const studyPlanPrompt = `${getTimeContext()}
      Você é um estrategista de estudos para ${profileLabel}.

      ENTRADA:
      - Data da Prova: ${edital.examDate}
      - Carga Horária Diária: ${edital.dailyHours} horas
      - Matérias do Edital:
      ${subjectsPrompt}

      TAREFA:
      Gere um plano de estudos otimizado.
      1. Ajuste o peso ideal (1-5) para cada matéria vinculando ao ID do edital.
      2. Gere um cronograma (DaySchedule) para os próximos 15 dias, distribuindo as horas diárias entre as matérias.
      3. Para cada sessão de estudo, sugira 1 ou 2 tópicos específicos do edital (baseado nos topics[] de cada matéria) que o usuário deve focar naquela sessão.
      4. Dê um conselho estratégico curto.

      RESTRIÇÕES:
      - O total de minutos por dia deve respeitar ${edital.dailyHours * 60} min.
      - O cronograma deve ser uma lista de objetos com 'date' (YYYY-MM-DD) e 'sessions' (lista de {subjectId, subjectName, minutes, topics}).
      - Os topics em cada session devem vir da lista de tópicos reais da matéria no edital.

      Retorne em JSON:`;

  const studyPlanSchema = {
    type: Type.OBJECT,
    properties: {
      subjects: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            editalSubjectId: { type: Type.STRING },
            weight: { type: Type.NUMBER },
            targetMinutes: { type: Type.NUMBER }
          },
          required: ["editalSubjectId", "weight", "targetMinutes"]
        }
      },
      proposedSchedule: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            date: { type: Type.STRING },
            sessions: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  subjectId: { type: Type.STRING },
                  subjectName: { type: Type.STRING },
                  minutes: { type: Type.NUMBER },
                  topics: { type: Type.ARRAY, items: { type: Type.STRING } }
                },
                required: ["subjectId", "subjectName", "minutes", "topics"]
              }
            }
          },
          required: ["date", "sessions"]
        }
      },
      advice: { type: Type.STRING }
    },
    required: ["subjects", "proposedSchedule", "advice"]
  };

  try {
    const response = await generateContentWithRetry({
      model: DEFAULT_MODEL,
      contents: studyPlanPrompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: studyPlanSchema
      }
    });
    return safeAIJsonParse(response.text);
  } catch (error) {
    if (shouldTryProviderFallbacks(error)) {
      try {
        return await tryJsonFallbacks(undefined, studyPlanPrompt, toJsonSchema(studyPlanSchema), 'study_plan');
      } catch (fallbackError) {
        console.error('Fallback OpenRouter também falhou em optimizeStudyPlan:', fallbackError);
        return handleAIError(fallbackError);
      }
    }
    return handleAIError(error);
  }
};

export const identifyAndProgramRecovery = async (topic: string, missedQuestions: QuizQuestion[], profile: StudyProfile = 'VESTIBULAR', explanationStyle: ExplanationStyle = 'Seja técnico e objetivo na explicação.') => {
  const questionsData = missedQuestions.map(q => ({
    question: q.question,
    userAnswer: q.options[q.userAnswer ?? -1] || 'Não respondida',
    correctAnswer: q.options[q.correctAnswer],
    explanation: q.explanation
  }));

  const recoveryPrompt = `${getTimeContext()}
      O estudante está com dificuldade severa no tópico "${topic}".
      Abaixo estão as questões que ele errou recentemente:
      ${JSON.stringify(questionsData)}

      Perfil: ${profile}.

      TAREFA:
      1. DIAGNÓSTICO: Identifique o padrão de erro.
      2. PLANO DE RECUPERAÇÃO: Sugira 3 passos imediatos.
      3. QUESTÕES DE CONTRAGOLPE: Gere 3 novas questões focadas nos pontos de falha. Use RIGOROSAMENTE a seguinte instrução para o campo "explanation": ${explanationStyle}
      4. FLASHCARDS DE RESGATE: Gere 3 flashcards.

      A Dica de Memorização ("memoryHint") nas questões DEVE ser uma explicação de alta intensidade que ensine uma forma definitiva de NÃO ERRAR mais. Mostre ao cérebro do usuário o caminho mais lógico (ou absurdo) para que o conhecimento fique preso para sempre na memória. Use mnemônicos, gatilhos visuais, rimas ou histórias inesquecíveis.

      Abuse da formatação Markdown (negrito, bullet points, quebras de linha duplas) para deixar a leitura fácil e arejada.

      Retorne em JSON rigoroso. Profundidade 8/10. Objetivo: Erro Zero.`;

  const recoverySchema = {
    type: Type.OBJECT,
    properties: {
      diagnosis: { type: Type.STRING },
      recoverySteps: { type: Type.ARRAY, items: { type: Type.STRING } },
      recoveryQuestions: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            question: { type: Type.STRING },
            options: { type: Type.ARRAY, items: { type: Type.STRING } },
            correctAnswer: { type: Type.INTEGER },
            explanation: { type: Type.STRING },
            memoryHint: { type: Type.STRING }
          },
          required: ["question", "options", "correctAnswer", "explanation", "memoryHint"]
        }
      },
      recoveryFlashcards: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            question: { type: Type.STRING },
            answer: { type: Type.STRING }
          },
          required: ["question", "answer"]
        }
      }
    },
    required: ["diagnosis", "recoverySteps", "recoveryQuestions", "recoveryFlashcards"]
  };

  try {
    const response = await generateContentWithRetry({
      model: DEFAULT_MODEL,
      contents: recoveryPrompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: recoverySchema
      }
    });
    return safeAIJsonParse(response.text);
  } catch (error) {
    if (shouldTryProviderFallbacks(error)) {
      try {
        return await tryJsonFallbacks(undefined, recoveryPrompt, toJsonSchema(recoverySchema), 'recovery_plan');
      } catch (fallbackError) {
        console.error('Fallback OpenRouter também falhou em identifyAndProgramRecovery:', fallbackError);
        return handleAIError(fallbackError);
      }
    }
    return handleAIError(error);
  }
};

export const getProactiveAdvice = async (stats: any, edital: EditalConfig, profile: StudyProfile = 'VESTIBULAR') => {
  const context = {
    stats,
    editalHeat: edital.subjects.map(s => ({ name: s.name, heat: s.heat || 0 })),
    activeProfile: profile,
    timestamp: new Date().toISOString()
  };

  const proactiveAdvicePrompt = `${getTimeContext()}
      Você é o Mentor Peixe, o guia TDAH do estudante.
      Seja breve, encorajador e estratégico.
      Dados do estudante: ${JSON.stringify(context)}

      TAREFA:
      1. GREETING: Uma saudação curta baseada no horário atual.
      2. INSIGHT: Um comentário sobre o progresso (ex: "Sua barra de matemática está esfriando!" ou "Você está voando hoje!").
      3. TASK: Uma sugestão de 1 tarefa imediata.

      Retorne em JSON: { "greeting": string, "insight": string, "task": string, "taskView": string }
      Opções de taskView: HUB, TIMER, FLASHCARDS, MATERIALS, TDH_QUESTOES, AI_DIRECT, SMART_REVISION.`;

  const proactiveAdviceSchema = {
    type: Type.OBJECT,
    properties: {
      greeting: { type: Type.STRING },
      insight: { type: Type.STRING },
      task: { type: Type.STRING },
      taskView: { type: Type.STRING }
    },
    required: ["greeting", "insight", "task", "taskView"]
  };

  try {
    const response = await generateContentWithRetry({
      model: LITE_MODEL,
      contents: proactiveAdvicePrompt,
      config: {
        thinkingConfig: { thinkingBudget: 0 },
        responseMimeType: "application/json",
        responseSchema: proactiveAdviceSchema
      }
    });
    return safeAIJsonParse(response.text);
  } catch (error) {
    if (shouldTryProviderFallbacks(error)) {
      try {
        return await tryJsonFallbacks(undefined, proactiveAdvicePrompt, toJsonSchema(proactiveAdviceSchema), 'proactive_advice');
      } catch (fallbackError) {
        console.error('Fallback OpenRouter também falhou em getProactiveAdvice:', fallbackError);
        return handleAIError(fallbackError);
      }
    }
    return handleAIError(error);
  }
};

export type EstiloMotivacao = 'biblica' | 'filosofica';

const MOTIVACAO_PADRAO: Record<EstiloMotivacao, string> = {
  biblica: "Tudo posso naquele que me fortalece. - Reflexão: Confie no seu processo e mantenha a calma.",
  filosofica: "Não é porque as coisas são difíceis que não ousamos; é porque não ousamos que elas são difíceis. (Sêneca) - Reflexão: Começar já é metade do caminho.",
};

export const getMotivacao = async (estilo: EstiloMotivacao = 'biblica'): Promise<string> => {
  const padrao = MOTIVACAO_PADRAO[estilo];
  const corpo = estilo === 'biblica'
    ? `Gere uma passagem curta e motivacional da Bíblia totalmente focada para um estudante com TDAH (foco, superação, ansiedade, perseverança).
      A linguagem deve ser inspiradora e focada no esforço, na superação e na esperança.
      O formato deve ser: "Passagem (Capítulo:Versículo) - Reflexão curta."`
    : `Gere uma frase curta e motivacional de um filósofo (estoicos, existencialistas, clássicos) voltada para um estudante com TDAH (foco, superação, ansiedade, perseverança).
      A frase precisa ser mesmo do autor citado: se não tiver certeza da autoria, escolha outra que você tenha.
      O formato deve ser: "Frase (Autor) - Reflexão curta."`;
  const prompt = `${getTimeContext()}
      ${corpo}
      Adicione uma reflexão rápida e pessoal de máximo 30 palavras para o estudante focar no dia de hoje.
      NÃO use emojis. NÃO use formatação com asteriscos.`;

  try {
    const response = await generateContentWithRetry({
      model: LITE_MODEL,
      contents: [
        { role: 'user', parts: [{ text: prompt }] }
      ],
    });
    return response.text?.trim() || padrao;
  } catch (error) {
    if (shouldTryProviderFallbacks(error)) {
      try {
        const fallbackText = await tryTextFallbacks(undefined, [{ role: 'user', content: prompt }], 0.7);
        return fallbackText?.trim() || padrao;
      } catch (fallbackError) {
        console.error('Fallback OpenRouter também falhou em getMotivacao:', fallbackError);
      }
    }
    console.error("Erro ao buscar motivação:", error);
    return padrao;
  }
};

/** Mantida para a tela Momento de Paz, que só usa a versão bíblica. */
export const getDailyBibleMotivation = (): Promise<string> => getMotivacao('biblica');

export const generateStudyCycle = async (edital: EditalConfig, totalCycleHours: number) => {
  const context = {
    subjects: edital.subjects.map(s => ({ 
      id: s.id, 
      name: s.name, 
      heat: s.heat, 
      topicsCount: s.topics.length 
    })),
    totalCycleHours
  };

  const studyCyclePrompt = `${getTimeContext()}
      Você é um Engenheiro de Aprendizagem Especialista em Ciclos de Estudo para TDAH.
      Sua tarefa é criar um CICLO DE ESTUDO OTIMIZADO baseado nos dados do edital abaixo.

      DADOS:
      ${JSON.stringify(context)}

      DIRETRIZES TDAH:
      1. Intercale matérias de naturezas diferentes (ex: Exatas -> Humanas).
      2. Sessões devem ter entre 45 e 120 minutos.
      3. Dê mais tempo para matérias com "heat" baixo (esfriando) ou muitos tópicos.
      4. O ciclo deve ser uma lista sequencial de passos que o aluno seguirá repetidamente.

      Retorne em JSON:
      {
        "steps": [
          { "subjectId": "string", "subjectName": "string", "durationMinutes": number }
        ]
      }`;

  const studyCycleSchema = {
    type: Type.OBJECT,
    properties: {
      steps: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            subjectId: { type: Type.STRING },
            subjectName: { type: Type.STRING },
            durationMinutes: { type: Type.NUMBER }
          },
          required: ["subjectId", "subjectName", "durationMinutes"]
        }
      }
    },
    required: ["steps"]
  };

  try {
    const response = await generateContentWithRetry({
      model: LITE_MODEL,
      contents: studyCyclePrompt,
      config: {
        thinkingConfig: { thinkingBudget: 0 },
        responseMimeType: "application/json",
        responseSchema: studyCycleSchema
      }
    });
    return safeAIJsonParse(response.text);
  } catch (error) {
    if (shouldTryProviderFallbacks(error)) {
      try {
        return await tryJsonFallbacks(undefined, studyCyclePrompt, toJsonSchema(studyCycleSchema), 'study_cycle');
      } catch (fallbackError) {
        console.error('Fallback OpenRouter também falhou em generateStudyCycle:', fallbackError);
        return handleAIError(fallbackError);
      }
    }
    return handleAIError(error);
  }
};

const generateGuidedLessonBase = async (subject: string, topic: string, profile: StudyProfile = 'VESTIBULAR', explanationStyle: ExplanationStyle = 'Seja técnico e objetivo na explicação.') => {
  const profileContext = profile === 'CONCURSO' 
    ? "Foco em concurso público: linguagem técnica e objetiva, com a precisão que a banca cobra. Só cite número de lei, decreto, emenda ou artigo se tiver certeza — na dúvida, explique sem citar: citação errada reprova. Não fale sobre editais, requisitos de inscrição ou credenciamento: isso não é conteúdo de estudo. Tom narrativo."
    : profile === 'FACULDADE'
    ? "Foco em disciplinas de nível superior/graduação acadêmica. Linguagem estruturada, reflexiva e cientificamente aprofundada."
    : "Foco em ENEM e grandes vestibulares. Linguagem didática e interdisciplinar.";

  const guidedLessonPrompt = `${getTimeContext()}
      Gere uma AULA GUIADA (Narrativa Contínua) sobre o tema "${topic}" da matéria "${subject}".
      ${profileContext}

      OBJETIVO: Conduzir o aluno em um fluxo de aprendizado imersivo para TDAH, sem exigir interação constante, mas mantendo o cérebro ativo através de uma narrativa.

      ESTRUTURA DA RESPOSTA: de 11 a 14 passos, nesta ordem:
      1. OPENING: Começa direto, engajando o aluno com uma pergunta ou fato curioso.
      2. OVERVIEW: O mapa do que será visto, em tópicos.
      3. NARRATIVE: Desenvolve o tema através de uma história ou exemplo prático ("Imagina que...").
      4. CONCEPT: A explicação técnica que a narrativa acabou de preparar — definição, requisitos, classificações.
      5. NARRATIVE: Um segundo caso, mais difícil que o primeiro, que force a distinção.
      6. CONCEPT: O que esse segundo caso ensina: exceções, limites, pegadinhas, o que confunde com temas vizinhos.
      7. QUESTION_PAUSE: Uma pergunta mental para ativar o recall. A resposta NÃO entra neste bloco, e sim no seguinte.
      8. REINFORCEMENT: Responde a pergunta e fecha o raciocínio.
      9. ANALOGY: Uma associação forte (ex: VAR no futebol, receita de bolo).
      10. CONCEPT: Os pontos que mais derrubam o candidato neste tema, um a um.
      11. CLOSING_APPLICATION: Como o tema cai na prova, com os erros clássicos de alternativa.
      Entre os passos 4 e 10 você pode acrescentar até 3 blocos NARRATIVE ou CONCEPT extras se o tema exigir.

      IMPORTANTE:
      - O campo "type" de cada passo é obrigatório e tem que ser EXATAMENTE um destes rótulos, em maiúsculas:
        OPENING, OVERVIEW, NARRATIVE, CONCEPT, QUESTION_PAUSE, REINFORCEMENT, ANALOGY, CLOSING_APPLICATION.
        Não marque tudo como NARRATIVE: cada passo recebe o tipo que corresponde ao seu papel na lista acima.
      - PROFUNDIDADE (o ponto mais importante): esta é uma aula, não um resumo. OPENING, OVERVIEW e
        QUESTION_PAUSE ficam entre 40 e 90 palavras. Todo bloco NARRATIVE, CONCEPT, REINFORCEMENT, ANALOGY e
        CLOSING_APPLICATION tem de 130 a 220 palavras — com o porquê de cada regra, não só o enunciado dela.
        A aula inteira precisa passar de 1.200 palavras. Uma aula de 400 palavras está errada.
      - Explique o raciocínio: por que a regra é assim, o que acontece quando falta cada requisito, onde ela
        se parece com um instituto vizinho e como diferenciar os dois.
      - O fluxo deve ser lógico: História -> Conceito -> Caso difícil -> Pergunta -> Resposta -> Associação.
      - Em cada passo, "keyPoints" é obrigatório: de 1 a 3 trechos copiados LITERALMENTE do próprio "content"
        daquele passo, escolhendo definições, requisitos, relações de causa e efeito ou conclusões essenciais.
        Copie caractere por caractere, sem reescrever nem resumir — eles são sublinhados na tela por busca
        exata dentro do texto. Só em OPENING e QUESTION_PAUSE é aceitável devolver uma lista vazia.
      - Não use emojis.

      Retorne em JSON rigoroso.`;

  const guidedLessonJsonSchema = {
    type: 'object',
    properties: {
      id: { type: 'string' },
      topic: { type: 'string' },
      steps: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            type: { type: 'string' },
            content: { type: 'string' },
            keyPoints: { type: 'array', items: { type: 'string' } },
            pauseAfterMilliseconds: { type: 'number' },
          },
          required: ['type', 'content', 'keyPoints'],
        },
      },
    },
    required: ['id', 'topic', 'steps'],
  };

  // Guards against both known truncation shapes: Gemini stopping mid-JSON
  // once it hits its output cap, and a free OpenRouter model ending a step's
  // "content" mid-sentence despite valid JSON syntax (see looksTruncated).
  // Além da truncagem, recusa a aula rasa. Uma geração real devolveu 8 passos somando 389 palavras, todos
  // marcados como NARRATIVE e sem um único keyPoint: na tela de Destaques isso vira meia página sem nenhum
  // trecho sublinhado. Os limites abaixo são folgados de propósito — barram o resumo, não a aula curta.
  const validateGuidedLesson = (parsed: any): boolean => {
    const steps = parsed?.steps;
    if (!Array.isArray(steps) || steps.length < 8) return false;
    if (!steps.every((step: any) => typeof step?.content === 'string' && !looksTruncated(step.content))) return false;
    const palavras = steps.reduce((total: number, step: any) => total + String(step.content).trim().split(/\s+/).length, 0);
    if (palavras < 700) return false;
    const tipos = new Set(steps.map((step: any) => String(step?.type || '').trim().toUpperCase()));
    return tipos.size >= 3;
  };

  try {
    const response = await generateContentWithRetry({
      model: DEFAULT_MODEL,
      contents: guidedLessonPrompt,
      config: {
        responseMimeType: "application/json",
        // 8 rich narrative steps routinely run longer than this SDK's default
        // output cap, which was silently truncating the JSON mid-generation —
        // safeAIJsonParse's salvage logic then returned a lesson with its
        // last step (or its "content" text) cut off instead of failing loudly.
        maxOutputTokens: 25000,
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            id: { type: Type.STRING },
            topic: { type: Type.STRING },
            steps: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  type: { type: Type.STRING },
                  content: { type: Type.STRING },
                  keyPoints: { type: Type.ARRAY, items: { type: Type.STRING } },
                  pauseAfterMilliseconds: { type: Type.NUMBER }
                },
                required: ["type", "content", "keyPoints"]
              }
            }
          },
          required: ["id", "topic", "steps"]
        }
      }
    });
    const parsed = safeAIJsonParse(response.text);
    if (!validateGuidedLesson(parsed)) {
      throw new Error('GUIDED_LESSON_TRUNCATED');
    }
    return parsed;
  } catch (error: any) {
    const isTruncation = error?.message === 'GUIDED_LESSON_TRUNCATED';
    if (isTruncation || shouldTryProviderFallbacks(error)) {
      if (isTruncation) console.warn('[guided_lesson] Resposta do Gemini veio cortada, tentando fallback.');
      try {
        return await tryJsonFallbacks(undefined, guidedLessonPrompt, guidedLessonJsonSchema, 'guided_lesson', validateGuidedLesson);
      } catch (fallbackError) {
        console.error('Os fallbacks de IA também falharam em generateGuidedLesson:', fallbackError);
        return handleAIError(fallbackError);
      }
    }
    if (isTruncation) throw new AIError('A IA gerou uma aula incompleta. Tente novamente.');
    return handleAIError(error);
  }
};

// Local AI (Ollama). Only used when the app runs on this machine's
// localhost (dev), where the daemon at :11434 is reachable from the browser.
const OLLAMA_URL = 'http://localhost:11434';
const OLLAMA_PREFERRED_MODELS = ['qwen3:4b-instruct-2507-q4_K_M', 'qwen3:4b'];
const OLLAMA_TIMEOUT_MS = 600000;

const findOllamaModel = async (): Promise<string | null> => {
  if (typeof window === 'undefined' || !['localhost', '127.0.0.1'].includes(window.location.hostname)) return null;
  try {
    const res = await fetch(`${OLLAMA_URL}/api/tags`, { signal: AbortSignal.timeout(1500) });
    if (!res.ok) return null;
    const names: string[] = ((await res.json())?.models ?? []).map((m: any) => m?.name).filter(Boolean);
    return OLLAMA_PREFERRED_MODELS.find((m) => names.includes(m)) ?? null;
  } catch {
    return null;
  }
};

const callOllamaJson = async (model: string, prompt: string, schema: any, validate: (parsed: any) => boolean): Promise<any> => {
  const res = await fetch(`${OLLAMA_URL}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      stream: false,
      keep_alive: '10m',
      format: schema,
      messages: [{ role: 'user', content: prompt }],
      options: { temperature: 0.3, num_ctx: 8192, num_predict: 4500 },
    }),
    signal: AbortSignal.timeout(OLLAMA_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Ollama HTTP ${res.status}`);
  const text = (await res.json())?.message?.content;
  if (!text) throw new Error('Ollama retornou vazio');
  const parsed = safeAIJsonParse(text);
  if (!validate(parsed)) throw new Error('Ollama retornou conteúdo incompleto');
  console.info(`[living_lesson] Aula gerada pela IA local (${model}).`);
  return parsed;
};

const generateLivingLessonBase = async (subject: string, topic: string, profile: StudyProfile = 'VESTIBULAR', explanationStyle: ExplanationStyle = 'Seja técnico e objetivo na explicação.') => {
  const sources = await gatherSources(subject, topic);
  const sourceBlock = sourcesPromptBlock(sources);
  const profileContext = profile === 'CONCURSO'
    ? "Foco em concurso público: linguagem técnica e objetiva, com a precisão que a banca cobra. Só cite número de lei, decreto, emenda ou artigo se tiver certeza — na dúvida, explique sem citar: citação errada reprova. Não fale sobre editais, requisitos de inscrição ou credenciamento: isso não é conteúdo de estudo."
    : profile === 'FACULDADE'
    ? "Foco em disciplinas de nível superior. Linguagem estruturada e cientificamente aprofundada."
    : "Foco em ENEM e grandes vestibulares. Linguagem didática e interdisciplinar.";

  const livingLessonPrompt = `${getTimeContext()}
      PEDIDO DO ALUNO (obrigatório, não mude): MATÉRIA = "${subject}"; ASSUNTO = "${topic}".
      Gere uma AULA VIVA exatamente sobre o ASSUNTO "${topic}" dentro da MATÉRIA "${subject}" (use o significado do assunto próprio dessa matéria), no formato de página ilustrada de livro/enciclopédia, dividida em exatamente 3 PÁGINAS. Nunca troque de assunto, nem trate de um tema vizinho.
      ${profileContext}
      Estilo de explicação pedido pelo aluno: ${explanationStyle}

      REGRAS GERAIS:
      - Todo o texto deve ser ORIGINAL, escrito por você em português do Brasil. Nunca copie trechos de livros ou materiais protegidos.
      - Cada parágrafo deve ter de 3 a 4 frases completas e informativas (nada de parágrafos de uma frase), com linguagem simples, pensados para quem tem TDAH.
      - Em datas use o formato brasileiro por extenso (ex.: "14 de julho de 1789" ou apenas o ano). Os "labels" do quadro "timeline" devem ser curtos (ano ou data curta).
      - Não use emojis. Não invente fatos, datas, leis, artigos ou autores: se não tiver certeza de um dado, não o inclua. Prefira MENOS itens (mínimo 3 por quadro) com dados corretos a mais itens com dados duvidosos. Nunca numere os itens dentro do texto (a numeração é automática).
      - "section" é o nome do capítulo ou área maior a que o tema pertence (ex.: "O Realismo no Brasil").
      - "seeAlso" lista de 3 a 5 temas relacionados da própria matéria.

      PÁGINA 1 (visão geral):
      - "lead": 2 a 3 frases que resumem o tema e despertam interesse.
      - "quote": por padrão, uma frase curta e original, escrita por você, com a ideia central do tema, com "author" igual a "Ideia central". Só use uma citação de terceiros se for literal, famosa, e você tiver certeza absoluta da obra e do autor (ex.: um verso ou trecho clássico em Literatura); nesse caso "author" no formato "Autor, Obra". Nunca atribua lemas, slogans ou frases a documentos, leis ou pessoas se não tiver certeza da fonte.
      - "boxes": exatamente 1 quadro do tipo "table" com 4 linhas (label curto + explicação de 1 frase), título curto.
      - "sections": 2 seções com "heading" curto e 2 parágrafos cada.

      PÁGINA 2 (aprofundamento):
      - "boxes": 1 quadro "steps" com 4 a 5 etapas (processo, sequência ou raciocínio do tema) e 1 quadro "timeline" com 4 a 5 marcos em ordem (datas reais; se o tema não tiver datas, use etapas ou conceitos em ordem lógica no campo label, curtos).
      - "sections": 1 seção com 2 parágrafos.
      - "profile": inclua APENAS se houver uma PESSOA central ao tema (autor, cientista, personagem histórica real) — nunca para leis, documentos, eventos ou conceitos. Campos: name (nome da pessoa), role (função em poucas palavras), bio de até 3 frases, works com 3 a 5 itens year+title (obras ou feitos reais e datados dessa pessoa). Se não houver uma pessoa central, omita "profile" por completo.

      PÁGINA 3 (revisão):
      - "boxes": 1 quadro "table" com título "Para fixar" e 4 linhas com os pontos essenciais.
      - "sections": 1 seção "Como cai em prova" com 2 parágrafos práticos para o perfil do aluno.

      Em páginas sem "lead" ou "quote", omita esses campos.
      ${sourceBlock}
      Retorne em JSON rigoroso.`;

  const boxGoogleSchema = {
    type: Type.OBJECT,
    properties: {
      kind: { type: Type.STRING },
      title: { type: Type.STRING },
      items: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: { label: { type: Type.STRING }, text: { type: Type.STRING } }, required: ['label', 'text'] } },
    },
    required: ['kind', 'title', 'items'],
  };
  const livingLessonGoogleSchema = {
    type: Type.OBJECT,
    properties: {
      subject: { type: Type.STRING },
      topic: { type: Type.STRING },
      section: { type: Type.STRING },
      seeAlso: { type: Type.ARRAY, items: { type: Type.STRING } },
      pages: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            lead: { type: Type.STRING },
            quote: { type: Type.OBJECT, properties: { text: { type: Type.STRING }, author: { type: Type.STRING } }, required: ['text', 'author'] },
            boxes: { type: Type.ARRAY, items: boxGoogleSchema },
            sections: {
              type: Type.ARRAY,
              items: { type: Type.OBJECT, properties: { heading: { type: Type.STRING }, paragraphs: { type: Type.ARRAY, items: { type: Type.STRING } } }, required: ['heading', 'paragraphs'] },
            },
            profile: {
              type: Type.OBJECT,
              properties: {
                name: { type: Type.STRING },
                role: { type: Type.STRING },
                bio: { type: Type.STRING },
                works: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: { year: { type: Type.STRING }, title: { type: Type.STRING } }, required: ['year', 'title'] } },
              },
              required: ['name', 'role', 'bio', 'works'],
            },
          },
          required: ['boxes', 'sections'],
        },
      },
    },
    required: ['subject', 'topic', 'section', 'seeAlso', 'pages'],
  };

  const validateLivingLesson = (parsed: any): boolean => {
    const fail = (reason: string) => {
      console.warn(`[living_lesson] resposta recusada: ${reason}`);
      return false;
    };
    const pages = parsed?.pages;
    if (!Array.isArray(pages) || pages.length < 2) return fail('menos de 2 páginas');
    if (!Array.isArray(parsed?.seeAlso)) return fail('sem seeAlso');
    const wanted = String(topic).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2);
    const haystack = JSON.stringify(pages).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    if (wanted.length > 0 && wanted.filter((w) => haystack.includes(w)).length < Math.ceil(wanted.length / 2)) return fail('fora do assunto pedido');
    for (const [i, page] of pages.entries()) {
      if (!Array.isArray(page?.sections) || page.sections.length === 0) return fail(`página ${i + 1} sem seções`);
      for (const sec of page.sections) {
        if (typeof sec?.heading !== 'string' || !Array.isArray(sec?.paragraphs) || sec.paragraphs.length === 0) return fail(`seção inválida na página ${i + 1}`);
        for (const para of sec.paragraphs) {
          if (typeof para !== 'string') return fail('parágrafo não é texto');
          if (para.length < 60) return fail(`parágrafo curto demais (${para.length} caracteres)`);
          if (looksTruncated(para)) return fail('parágrafo cortado no meio');
        }
      }
      if (!Array.isArray(page?.boxes)) return fail(`página ${i + 1} sem boxes`);
      for (const box of page.boxes) {
        if (!['table', 'steps', 'timeline'].includes(box?.kind) || !Array.isArray(box?.items) || box.items.length === 0) return fail(`quadro inválido na página ${i + 1}`);
        if (!box.items.every((it: any) => typeof it?.label === 'string' && typeof it?.text === 'string')) return fail('item de quadro sem label/text');
      }
    }
    return true;
  };

  const generateOnline = async (): Promise<IllustratedLesson> => {
    try {
      const response = await generateContentWithRetry({
        model: DEFAULT_MODEL,
        contents: livingLessonPrompt,
        config: { responseMimeType: 'application/json', maxOutputTokens: 25000, responseSchema: livingLessonGoogleSchema },
      });
      const parsed = safeAIJsonParse(response.text);
      if (!validateLivingLesson(parsed)) throw new Error('LIVING_LESSON_INVALID');
      return applySourceGuard({ ...parsed, subject, topic }, sources);
    } catch (error: any) {
      const isInvalid = error?.message === 'LIVING_LESSON_INVALID';
      if (isInvalid || shouldTryProviderFallbacks(error)) {
        try {
          const fallbackLesson = await tryJsonFallbacks(undefined, livingLessonPrompt, toJsonSchema(livingLessonGoogleSchema), 'living_lesson', validateLivingLesson);
          return applySourceGuard({ ...fallbackLesson, subject, topic }, sources);
        } catch (fallbackError) {
          console.error('Os fallbacks de IA também falharam em generateLivingLesson:', fallbackError);
          return handleAIError(fallbackError);
        }
      }
      return handleAIError(error);
    }
  };

  try {
    return await generateOnline();
  } catch (onlineError) {
    // Last resort: the local model, only when the app runs on this machine.
    const localModel = await findOllamaModel();
    if (!localModel) throw onlineError;
    try {
      const compactPrompt = `${livingLessonPrompt.replace(sourceBlock, sourcesPromptBlock(sources, 0.4))}
      MODO COMPACTO: parágrafos de 2 a 3 frases; quadros com no máximo 4 itens; no máximo 2 seções por página; não repita informações entre páginas.`;
      const local = await callOllamaJson(localModel, compactPrompt, toJsonSchema(livingLessonGoogleSchema), validateLivingLesson);
      console.warn(`[living_lesson] Provedores online falharam; aula gerada pela IA local (${localModel}).`);
      return applySourceGuard({ ...local, subject, topic }, sources);
    } catch (localError) {
      console.warn('[living_lesson] IA local também falhou:', localError);
      throw onlineError;
    }
  }
};

export const getQuickExplanation = async (topic: string, context?: string, profile: StudyProfile = 'VESTIBULAR') => {
  const systemInstruction = `Você é um tutor especializado em TDAH altamente didático e focado em reter atenção.
Seu objetivo é explicar o fragmento de texto ou o assunto fornecido de forma direta, clara, usando metáforas visuais, bullet points e o mínimo de enrolação possível.`;
  const quickExplanationPrompt = `Assunto: ${topic}\n\nContexto Adicional: ${context || 'Nenhum'}\n\nPor favor, explique isso de forma concisa e direta para um estudante com foco no perfil ${profile}. Use formatação Markdown.`;

  try {
    const response = await generateContentWithRetry({
      model: DEFAULT_MODEL,
      contents: quickExplanationPrompt,
      config: {
        systemInstruction,
        temperature: 0.5,
      }
    });
    return response.text || "Sem resposta da IA.";
  } catch (error) {
    if (shouldTryProviderFallbacks(error)) {
      try {
        return await tryTextFallbacks(systemInstruction, [{ role: 'user', content: quickExplanationPrompt }], 0.5);
      } catch (fallbackError) {
        console.error('Fallback OpenRouter também falhou em getQuickExplanation:', fallbackError);
        return handleAIError(fallbackError);
      }
    }
    return handleAIError(error);
  }
};

// Lessons consult the private study-material base too (see withFontes).
export const generateStudyContent = (...args: Parameters<typeof generateStudyContentBase>) =>
  withFontes(args[0], () => generateStudyContentBase(...args));
export const generateGuidedLesson = (...args: Parameters<typeof generateGuidedLessonBase>) =>
  withFontes(`${args[0]}: ${args[1]}`, () => generateGuidedLessonBase(...args));
export const generateLivingLesson = (...args: Parameters<typeof generateLivingLessonBase>) =>
  withFontes(`${args[0]}: ${args[1]}`, () => generateLivingLessonBase(...args));
