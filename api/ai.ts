import type { IncomingMessage, ServerResponse } from 'node:http';
import firebaseConfig from '../firebase-applet-config.json' with { type: 'json' };

// Server-side gateway for Groq and OpenRouter. The provider keys live only in
// server environment variables (GROQ_API_KEY, OPENROUTER_API_KEY — never with a
// VITE_ prefix) so they are not shipped in the public JavaScript. Callers must
// be signed in, or be a visitor using the app from its own origin within a rate limit;
// on a local dev machine (non-production, loopback host) both checks are skipped.

// Bindings do Cloudflare (objetos, não strings) chegam aqui pelo adaptador de
// functions/: é assim que a IA da própria Cloudflare é usada sem nenhuma chave.
type ApiRequest = IncomingMessage & { body?: unknown; bindings?: Record<string, unknown> };
type Provider = 'groq' | 'openrouter' | 'cloudflare' | 'gemini';

const MAX_BODY_BYTES = 1_000_000;
const REQUEST_TIMEOUT_MS = 55_000;
// Some Vercel API-route type environments expose the one-argument fetch overload.
// Keep the standard RequestInit call explicit so local and Vercel checks agree.
const fetchWithOptions = globalThis.fetch as unknown as (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

const PROVIDERS: Record<Provider, { url: string; envKey: string; allowModel: (model: string) => boolean }> = {
  groq: {
    url: 'https://api.groq.com/openai/v1/chat/completions',
    envKey: 'GROQ_API_KEY',
    allowModel: (model) => ['openai/gpt-oss-120b', 'openai/gpt-oss-20b'].includes(model),
  },
  openrouter: {
    url: 'https://openrouter.ai/api/v1/chat/completions',
    envKey: 'OPENROUTER_API_KEY',
    // Free models only, so a caller can never pick a paid model on the owner's account.
    allowModel: (model) => /^[\w.-]+\/[\w.:-]+:free$/.test(model) && model.length <= 80,
  },
  // A IA da própria Cloudflare: não usa URL nem chave, e sim o binding AI
  // (wrangler.toml). Cota separada do Groq e da OpenRouter, e por ser interna
  // não existe chave que possa vazar.
  cloudflare: {
    url: '',
    envKey: '',
    allowModel: (model) => /^@cf\/[\w.-]+\/[\w.:-]+$/.test(model) && model.length <= 80,
  },
  gemini: {
    url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    envKey: 'GOOGLE_AI_API_KEY',
    allowModel: (model) => /^gemini-[\w.-]+$/.test(model) && model.length <= 60,
  },
};

const aiBinding = (request: ApiRequest): { run: (model: string, input: unknown) => Promise<any> } | null => {
  const binding = request.bindings?.AI as { run?: unknown } | undefined;
  return binding && typeof binding.run === 'function' ? (binding as any) : null;
};

const sendJson = (response: ServerResponse, status: number, body: Record<string, unknown>) => {
  response.statusCode = status;
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('Cache-Control', 'no-store');
  response.end(JSON.stringify(body));
};

const readBody = async (request: ApiRequest): Promise<unknown> => {
  if (request.body !== undefined) return request.body;
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.byteLength;
    if (size > MAX_BODY_BYTES) throw new Error('PAYLOAD_TOO_LARGE');
    chunks.push(buffer);
  }
  const rawBody = Buffer.concat(chunks).toString('utf8');
  return rawBody ? JSON.parse(rawBody) : null;
};

const getAuthorizationToken = (request: ApiRequest): string | null => {
  const header = request.headers.authorization;
  if (typeof header !== 'string') return null;
  return header.match(/^Bearer\s+(.+)$/i)?.[1]?.trim() || null;
};

const verifyFirebaseToken = async (idToken: string): Promise<string | null> => {
  const apiKey = process.env.FIREBASE_API_KEY || firebaseConfig.apiKey;
  const response = await fetchWithOptions(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken }),
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) return null;
  const data = await response.json() as { users?: Array<{ localId?: string }> };
  return data.users?.[0]?.localId || null;
};

const isLocalDev = (request: ApiRequest): boolean => {
  if (process.env.NODE_ENV === 'production' || process.env.VERCEL) return false;
  const host = String(request.headers.host || '').split(':')[0];
  return ['localhost', '127.0.0.1', '[::1]', '::1'].includes(host);
};


// Primeiro portão, contra rajadas: fica na memória da instância, então é só um quebra-molas.
// A cota de verdade é a do D1, logo abaixo, que sobrevive entre requisições e entre instâncias.
const GUEST_WINDOW_MS = 10 * 60 * 1000;
const GUEST_MAX_REQUESTS = 60;
const guestHits = new Map<string, { count: number; resetAt: number }>();

// Cota diária persistente (tabela ia_cota no D1). Sem ela o limitador acima zerava a cada
// instância nova do Worker, o que deixava a cota de IA aberta para quem insistisse.
// O login no app é opcional: dá para estudar inteiro sem conta, e é o que quase todo mundo faz
// (inclusive o dono). Por isso a cota de "visitante" não pode ser de degustação — ela é a cota
// normal de um aluno de verdade. O que ela corta é quem automatiza centenas de chamadas.
const COTA_VISITANTE = 50;   // quem usa sem conta: um dia de estudo pesado cabe aqui
const COTA_CONTA = 200;      // quem entrou com a conta Google
const COTA_GLOBAL = 1500;    // teto do app inteiro, para um pico não queimar a cota do dia
// Teto só de quem usa sem conta, dentro do teto global. Separar os dois é o que impede que
// um abuso automatizado de "visitantes" queime a cota dos alunos que entraram com a conta:
// no pior caso o abuso consome este pedaço e para, e quem tem conta continua estudando.
const COTA_GLOBAL_VISITANTES = 600;

type D1Like = {
  prepare: (sql: string) => { bind: (...values: unknown[]) => { first: <T>(column?: string) => Promise<T | null> } };
};

const SQL_COBRAR = `INSERT INTO ia_cota (chave, dia, contagem) VALUES (?1, ?2, 1)
  ON CONFLICT(chave) DO UPDATE SET
    contagem = CASE WHEN ia_cota.dia = ?2 THEN ia_cota.contagem + 1 ELSE 1 END,
    dia = ?2
  RETURNING contagem`;
// Ler sem cobrar. Antes havia só o INSERT acima, e ele era disparado na ENTRADA: toda tentativa
// de provedor custava um pedido da cota, inclusive as que falhavam. Como o app tenta os
// provedores em fila (services/geminiService.ts) e a geração de questões tenta cinco modelos
// (functions/api/flashcard-questions.ts), uma única ação do aluno chegava a consumir 10 dos 50
// pedidos do dia — cinco usos esgotavam o dia inteiro, e ele recebia "entre com sua conta" sem
// entender por quê. Agora a entrada só LÊ, e a cobrança acontece quando a resposta vem.
const SQL_LER = `SELECT CASE WHEN dia = ?2 THEN contagem ELSE 0 END AS contagem FROM ia_cota WHERE chave = ?1`;

// O dia da cota é o dia NO BRASIL, não em UTC. Com `toISOString()` a cota virava às 21h de Brasília:
// quem estudava à noite começava o dia com o limite já zerado às 21h e o perdia de novo à meia-noite.
// O Brasil não tem mais horário de verão desde 2019, então o -3 fixo é o reserva seguro se o runtime
// vier sem dados de fuso.
const diaDeHoje = () => {
  try {
    // 'en-CA' formata como AAAA-MM-DD, que é exatamente a chave que o banco guarda.
    return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  } catch {
    return new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
  }
};

// O IP é dado pessoal, então nunca é gravado: vai só o resumo SHA-256 dele junto com a data.
// Como a data entra no cálculo, o identificador muda sozinho todo dia.
const resumir = async (valor: string, dia: string): Promise<string> => {
  const bytes = new TextEncoder().encode(`${dia}:${valor}`);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
};

/** Quanto esta chave já gastou hoje. `null` = banco indisponível; 0 = ainda não gastou nada. */
const ler = async (db: D1Like, chave: string, dia: string): Promise<number | null> => {
  try {
    const total = await db.prepare(SQL_LER).bind(chave, dia).first<number>('contagem');
    return typeof total === 'number' ? total : 0; // sem linha ainda é zero, não é falha
  } catch {
    return null; // banco indisponível: deixa passar em vez de derrubar a IA do app
  }
};

/** Cobra um pedido. Só é chamado quando o provedor respondeu de verdade. */
const cobrar = async (db: D1Like, chave: string, dia: string): Promise<void> => {
  try {
    await db.prepare(SQL_COBRAR).bind(chave, dia).first<number>('contagem');
  } catch {
    /* banco indisponível: não dá para cobrar, e derrubar o pedido por isso seria pior */
  }
};

type Recusa = { tipo: 'global' | 'conta' | 'visitante'; mensagem: string };
/** `recusa` preenchida = fora da cota. `cobrar` é chamado só se o provedor responder. */
type Controle = { recusa: Recusa | null; cobrar: () => Promise<void> };

const NADA_A_COBRAR: Controle = { recusa: null, cobrar: async () => {} };

// Os limites são comparados com `>=` porque a leitura acontece ANTES da cobrança: na chamada de
// número 201 o banco ainda mostra 200 gastos. O limite efetivo é o mesmo de antes (200 passam,
// a 201ª é recusada), só mudou de que lado da cobrança a conta é lida.
const controlarCota = async (
  request: ApiRequest,
  identidade: { logado: boolean; id: string },
): Promise<Controle> => {
  const db = request.bindings?.FONTES as D1Like | undefined;
  if (!db || typeof db.prepare !== 'function') return NADA_A_COBRAR; // sem D1 (Vercel, dev): só o portão em memória

  const dia = diaDeHoje();
  const recusar = (tipo: Recusa['tipo'], mensagem: string): Controle => ({ recusa: { tipo, mensagem }, cobrar: async () => {} });

  const usoGlobal = await ler(db, 'global', dia);
  if (usoGlobal !== null && usoGlobal >= COTA_GLOBAL) {
    // Teto do app inteiro: entrar na conta não adianta, então a mensagem não pede login.
    return recusar('global', 'A IA do app bateu o limite de uso de hoje. Tente de novo mais tarde.');
  }

  if (!identidade.logado) {
    const usoVisitantes = await ler(db, 'global-visitantes', dia);
    if (usoVisitantes !== null && usoVisitantes >= COTA_GLOBAL_VISITANTES) {
      // Aqui entrar na conta ADIANTA: a cota de quem tem conta é outra, e é por isso que
      // esta mensagem pede login enquanto a do teto global não pede.
      return recusar('visitante', 'A IA para quem usa sem conta bateu o limite de hoje. Entre com sua conta Google para continuar estudando.');
    }
  }

  const chave = identidade.logado ? `c:${identidade.id}` : `v:${await resumir(identidade.id, dia)}`;
  const uso = await ler(db, chave, dia);
  if (uso !== null) {
    if (identidade.logado && uso >= COTA_CONTA) {
      return recusar('conta', `Você usou seus ${COTA_CONTA} pedidos de IA de hoje. O limite volta amanhã.`);
    }
    if (!identidade.logado && uso >= COTA_VISITANTE) {
      return recusar('visitante', `Você usou seus ${COTA_VISITANTE} pedidos de IA de hoje. Entre com sua conta Google para continuar estudando.`);
    }
  }

  // Dentro da cota: a cobrança fica pendurada aqui e só roda se a resposta vier.
  const chaves = identidade.logado ? ['global', chave] : ['global', 'global-visitantes', chave];
  return { recusa: null, cobrar: () => Promise.all(chaves.map((c) => cobrar(db, c, dia))).then(() => {}) };
};

const cabecalho = (request: ApiRequest, nome: string): string | undefined => {
  const valor = request.headers[nome];
  return (Array.isArray(valor) ? valor[0] : valor)?.trim() || undefined;
};

/**
 * Identidade do visitante na cota de IA. Só vale o que a borda escreve.
 *
 * Antes isto lia o PRIMEIRO item de `x-forwarded-for`, que é justamente a parte que o
 * cliente manda: quem enviasse um valor diferente a cada chamada era um visitante novo
 * toda vez, e as cotas (50/dia, 60 a cada 10 min, e o resumo guardado no D1) não
 * seguravam nada. `cf-connecting-ip` e `x-real-ip` são postos pela borda e não vêm do
 * cliente; no `x-forwarded-for`, o ÚLTIMO item é o que o proxy mais próximo acrescentou
 * (os primeiros podem ter vindo de fora), então é esse que serve de reserva.
 */
export const clientIp = (request: ApiRequest): string => {
  const daBorda = cabecalho(request, 'cf-connecting-ip') || cabecalho(request, 'x-real-ip');
  if (daBorda) return daBorda;
  const ultimo = cabecalho(request, 'x-forwarded-for')?.split(',').pop()?.trim();
  return ultimo || request.socket?.remoteAddress || 'unknown';
};

const allowGuest = (request: ApiRequest): boolean => {
  const now = Date.now();
  if (guestHits.size > 5000) for (const [key, hit] of guestHits) if (hit.resetAt < now) guestHits.delete(key);
  const key = clientIp(request);
  const hit = guestHits.get(key);
  if (!hit || hit.resetAt < now) {
    guestHits.set(key, { count: 1, resetAt: now + GUEST_WINDOW_MS });
    return true;
  }
  hit.count += 1;
  return hit.count <= GUEST_MAX_REQUESTS;
};

// Browsers always send Origin on a cross-site or same-site POST; it must match the host serving the app.
// ATENÇÃO: isto filtra o navegador de outra pessoa, não um script. `Origin` é proibido ao
// JavaScript da página, mas curl escreve o valor que quiser. Quem segura abuso automatizado
// são as cotas abaixo (presas ao IP que a BORDA informa — ver clientIp) e os tetos global e
// de visitantes, nunca este teste.
const isSameOrigin = (request: ApiRequest): boolean => {
  const origin = request.headers.origin;
  const host = request.headers.host;
  if (typeof origin !== 'string' || typeof host !== 'string') return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
};

const PROVIDER_NAMES: Provider[] = ['groq', 'openrouter', 'cloudflare', 'gemini'];

const providerFromUrl = (request: ApiRequest): Provider | null => {
  try {
    const value = new URL(request.url || '', 'http://localhost').searchParams.get('provider');
    return PROVIDER_NAMES.includes(value as Provider) ? (value as Provider) : null;
  } catch {
    return null;
  }
};

const isConfigured = (provider: Provider, request?: ApiRequest): boolean =>
  provider === 'cloudflare' ? !!(request && aiBinding(request)) : !!process.env[PROVIDERS[provider].envKey]?.trim();

const normalizeRequest = (provider: Provider, input: unknown): Record<string, unknown> | null => {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const body = input as Record<string, any>;
  if (typeof body.model !== 'string' || !PROVIDERS[provider].allowModel(body.model)) return null;
  if (!Array.isArray(body.messages) || body.messages.length < 1 || body.messages.length > 100) return null;

  const messages = body.messages.map((message: any) => {
    if (!message || !['system', 'user', 'assistant'].includes(message.role) || typeof message.content !== 'string') return null;
    return { role: message.role, content: message.content };
  });
  if (messages.some((message: unknown) => message === null)) return null;

  const normalized: Record<string, unknown> = { model: body.model, messages };
  if (typeof body.temperature === 'number' && Number.isFinite(body.temperature)) {
    normalized.temperature = Math.max(0, Math.min(2, body.temperature));
  }
  const requestedCompletionTokens = body.max_completion_tokens ?? body.max_tokens;
  if (typeof requestedCompletionTokens === 'number' && Number.isFinite(requestedCompletionTokens)) {
    const maxCompletionTokens = Math.max(1, Math.min(24_000, Math.floor(requestedCompletionTokens)));
    if (provider === 'groq') normalized.max_completion_tokens = maxCompletionTokens;
    else normalized.max_tokens = maxCompletionTokens;
  }
  if (body.response_format && typeof body.response_format === 'object' &&
      ['json_schema', 'json_object'].includes(body.response_format.type)) {
    normalized.response_format = body.response_format;
  }
  if (provider === 'openrouter' && body.reasoning && typeof body.reasoning === 'object' && typeof body.reasoning.enabled === 'boolean') {
    normalized.reasoning = { enabled: body.reasoning.enabled };
  }
  if (provider === 'groq' && ['low', 'medium', 'high'].includes(body.reasoning_effort)) {
    normalized.reasoning_effort = body.reasoning_effort;
  }
  if (provider === 'groq' && typeof body.include_reasoning === 'boolean') {
    normalized.include_reasoning = body.include_reasoning;
  }
  return normalized;
};

export const handleAIRequest = async (request: ApiRequest, response: ServerResponse) => {
  if (request.method === 'GET') {
    // Which providers are set up on the server (no secrets, just booleans).
    return sendJson(response, 200, {
      groq: isConfigured('groq'),
      openrouter: isConfigured('openrouter'),
      cloudflare: isConfigured('cloudflare', request),
      gemini: isConfigured('gemini'),
    });
  }
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'GET, POST');
    return sendJson(response, 405, { error: 'Método não permitido.' });
  }

  const provider = providerFromUrl(request);
  if (!provider) return sendJson(response, 400, { error: 'Provedor inválido.' });
  const binding = provider === 'cloudflare' ? aiBinding(request) : null;
  const apiKey = provider === 'cloudflare' ? undefined : process.env[PROVIDERS[provider].envKey]?.trim();
  if (provider === 'cloudflare' ? !binding : !apiKey) {
    return sendJson(response, 503, { error: 'Este provedor de IA ainda não foi configurado no servidor.' });
  }

  // Fica pendurada aqui e só roda se o provedor responder de verdade: tentativa que falha não
  // custa pedido da cota do aluno.
  let cobrarCota: (() => Promise<void>) | null = null;

  if (!isLocalDev(request)) {
    const idToken = getAuthorizationToken(request);
    let identidade: { logado: boolean; id: string };
    if (idToken) {
      // Signed-in users: the Firebase token must be valid.
      let uid: string | null;
      try {
        uid = await verifyFirebaseToken(idToken);
      } catch {
        return sendJson(response, 503, { error: 'Não foi possível validar sua sessão agora.' });
      }
      if (!uid) return sendJson(response, 401, { error: 'Sua sessão expirou. Entre novamente para continuar.' });
      identidade = { logado: true, id: uid };
    } else {
      // Visitors (no login) can still use the app, as before, but only from the app itself and within a rate limit.
      if (!isSameOrigin(request)) return sendJson(response, 403, { error: 'Origem não permitida.' });
      if (!allowGuest(request)) {
        response.setHeader('Retry-After', String(Math.ceil(GUEST_WINDOW_MS / 1000)));
        return sendJson(response, 429, { error: 'Muitos pedidos em pouco tempo. Tente de novo em alguns minutos.' });
      }
      identidade = { logado: false, id: clientIp(request) };
    }

    // Falha no controle de cota nunca pode derrubar a IA do app: no pior caso, deixa passar.
    const controle = await controlarCota(request, identidade).catch(() => null);
    const recusa = controle?.recusa;
    if (recusa) {
      response.setHeader('Retry-After', '3600');
      // Cabeçalho próprio: sem ele o app leria este 429 como "provedor sem cota" e sairia
      // tentando todos os outros provedores, colocando cada um de castigo por engano.
      response.setHeader('X-Cota-Esgotada', recusa.tipo);
      return sendJson(response, 429, { error: recusa.mensagem, precisaEntrar: recusa.tipo === 'visitante' });
    }
    cobrarCota = controle?.cobrar ?? null;
  }

  let rawBody: unknown;
  try {
    rawBody = await readBody(request);
  } catch (error) {
    const tooLarge = error instanceof Error && error.message === 'PAYLOAD_TOO_LARGE';
    return sendJson(response, tooLarge ? 413 : 400, { error: tooLarge ? 'A solicitação excede o limite permitido.' : 'Não foi possível ler a solicitação.' });
  }
  const body = normalizeRequest(provider, rawBody);
  if (!body) return sendJson(response, 400, { error: 'A solicitação está inválida.' });

  const upstreamController = new AbortController();
  const abortForDisconnect = () => {
    if (!response.writableEnded && !upstreamController.signal.aborted) {
      upstreamController.abort(new DOMException('Cliente desconectado.', 'AbortError'));
    }
  };
  const timeout = setTimeout(() => {
    if (!upstreamController.signal.aborted) {
      upstreamController.abort(new DOMException('Tempo limite do provedor excedido.', 'TimeoutError'));
    }
  }, REQUEST_TIMEOUT_MS);
  const onResponseClose = () => { if (!response.writableEnded) abortForDisconnect(); };
  request.once('aborted', abortForDisconnect);
  response.once('close', onResponseClose);

  try {
    if (binding) {
      // O binding devolve { response: "..." } em vez do formato da OpenAI que o
      // app espera; traduzimos aqui para o resto do código não precisar saber.
      const { model, ...rest } = body as Record<string, unknown>;
      const saida: any = await binding.run(String(model), rest);
      const conteudo = typeof saida?.response === 'string'
        ? saida.response
        : typeof saida?.choices?.[0]?.message?.content === 'string'
          ? saida.choices[0].message.content
          : '';
      if (cobrarCota) await cobrarCota();
      response.statusCode = 200;
      response.setHeader('Content-Type', 'application/json; charset=utf-8');
      response.setHeader('Cache-Control', 'no-store');
      return response.end(JSON.stringify(
        saida?.choices ? saida : { choices: [{ message: { role: 'assistant', content: conteudo }, finish_reason: 'stop' }] },
      ));
    }
    const upstream = await fetchWithOptions(PROVIDERS[provider].url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
      signal: upstreamController.signal,
    });
    const responseText = await upstream.text();
    // Só o que o provedor entregou é cobrado. Um 429 da Groq ou um 503 da OpenRouter custam zero
    // ao aluno: é o app tentando o próximo da fila, não ele pedindo outra coisa.
    if (upstream.ok && cobrarCota) await cobrarCota();
    response.statusCode = upstream.status;
    response.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/json; charset=utf-8');
    response.setHeader('Cache-Control', 'no-store');
    // Quando a Groq diz "volte em 7 s", esse prazo morria aqui: sem ele o app punha o provedor
    // bom de castigo por 60 s e o resto do simulado saía dos provedores menores.
    const retryAfter = upstream.headers.get('retry-after');
    if (retryAfter) response.setHeader('Retry-After', retryAfter);
    return response.end(responseText);
  } catch (error) {
    const timedOut = upstreamController.signal.reason?.name === 'TimeoutError' || (error instanceof Error && error.name === 'TimeoutError');
    if (response.destroyed || response.writableEnded || upstreamController.signal.reason?.name === 'AbortError') return;
    console.warn(`[ai:${provider}] Falha ao encaminhar solicitação${timedOut ? ' (timeout)' : ''}.`);
    return sendJson(response, timedOut ? 504 : 502, { error: timedOut ? 'O provedor demorou demais para responder.' : 'Não foi possível conectar ao provedor.' });
  } finally {
    clearTimeout(timeout);
    request.removeListener('aborted', abortForDisconnect);
    response.removeListener('close', onResponseClose);
  }
};

export default handleAIRequest;
