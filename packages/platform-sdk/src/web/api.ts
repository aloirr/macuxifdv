import type { MetodoHttp } from '../ambiente';
import { CABECALHO_CSRF, VALOR_CSRF } from '../cookie-sessao';
import { CABECALHO_TENANT_PLATAFORMA } from '../plataforma';
import { PROXY_BASE } from '../proxy-base';
import { CABECALHO_USO, ehFimDeSessao, expiracoesNoRelogioLocal, lerExpiracoesDaResposta, VALOR_USO } from '../sessao-inatividade';
import { clearSession, getToken, guardarExpiracoesDaSessao, registrarRenovador, updateTokens, type FimDaSessao, type ResultadoRenovacao } from './session';

/**
 * Servidor do BKO (T-0003 F2). Padrão: a API real (`apps/api`, porta 8100), com login do Core e TODAS as chamadas pelo
 * proxy same-origin do Next (`/api-proxy`, sem CORS). Demonstração: `NEXT_PUBLIC_API_MODO=demo` → mock-api da Fase M
 * (porta 8000, chamadas diretas, login fake).
 */
export type ModoApiWeb = 'v1' | 'demo';

export function lerModoApiWeb(valor: string | undefined): ModoApiWeb {
  return valor?.trim().toLowerCase() === 'demo' ? 'demo' : 'v1';
}

export const MODO_API: ModoApiWeb = lerModoApiWeb(process.env.NEXT_PUBLIC_API_MODO);

export function urlPadraoDaApi(modo: ModoApiWeb): string {
  return modo === 'demo' ? 'http://localhost:8000/v1' : 'http://localhost:8100/v1';
}

export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? urlPadraoDaApi(MODO_API)).replace(/\/$/, '');

/**
 * Falha de rede no navegador. Na API real a chamada vai ao proxy same-origin (`/api-proxy`), e o endereço gravado no build
 * (na imagem da demo, o interno `http://api:8100/v1`, T-0074) não diz nada ao usuário, então não aparece. Na demonstração
 * (mock-api) o endereço ajuda quem está rodando no PC.
 */
export function mensagemSemConexao(modo: ModoApiWeb, url: string = API_URL): string {
  return modo === 'demo' ? `Sem conexão com o servidor (${url}). Confira se o mock-api está rodando.` : 'Sem conexão com o servidor. Confira a internet e tente de novo.';
}

/** Erro no formato da API: v1 `{ codigo, mensagem, detalhes }` (ErroApiSchema) ou Fase M `{ code, message, details }`. */
export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'ApiRequestError';
  }

  /** 503 file_locked: a planilha está aberta no Excel; a mudança ficou guardada no mock-api. */
  get isFileLocked() {
    return this.code === 'file_locked';
  }
}

type Query = Record<string, string | number | undefined | null>;

export interface RequestOptions {
  method?: MetodoHttp;
  body?: unknown;
  query?: Query;
  signal?: AbortSignal;
  /**
   * T-0117 (ADR 0038): login e troca de senha do BKO na API real. Manda `X-Macuxi-CSRF: 1`: a API grava o token de renovação
   * no cookie httpOnly e a resposta vem SEM o `refresh_token` (valide com o schema web do Core). Ignorado na demonstração.
   */
  sessaoWeb?: boolean;
  /**
   * Chamada que não usa a sessão aberta (ex.: troca voluntária de senha, que se prova pela senha atual): não manda o token de
   * acesso e, no 401, não renova nem encerra a sessão; o 401 vira só o `ApiRequestError` (ex.: senha atual errada).
   * Combina com `sessaoWeb` (cookie/CSRF).
   */
  semToken?: boolean;
  /**
   * ADR 0079 D2 (`x-macuxi-uso: 1`): esta chamada conta como uso da sessão? Ausente = a regra padrão (métodos diferentes de
   * `GET` sempre; `GET` só o primeiro depois de um clique ou tecla). `false` = nunca (consulta automática, `refetchInterval`);
   * `true` = sempre (ex.: o "Continuar").
   */
  uso?: boolean;
}

// ---------- uso da sessão (ADR 0079 D2) ----------

/**
 * Quem decide se a requisição leva `x-macuxi-uso: 1`. Um clique ou tecla (`marcarInteracao`) libera o próximo `GET`; os
 * métodos diferentes de `GET` sempre levam. Um rastreador por cliente (o BKO usa o `rastreadorDeUso`; o portal pode criar o
 * seu ou usar o mesmo).
 */
export interface RastreadorDeUso {
  /** O usuário agiu (`pointerdown`/`keydown`): o próximo `GET` conta como uso. */
  marcarInteracao(): void;
  /** Consome a marca: `true` quando esta chamada conta como uso. */
  contaComoUso(metodo: string, uso?: boolean): boolean;
  /** Os cabeçalhos de uso desta chamada (`{}` ou `{ 'x-macuxi-uso': '1' }`). */
  cabecalhos(metodo: string, uso?: boolean): Record<string, string>;
}

export function criarRastreadorDeUso(): RastreadorDeUso {
  let interagiu = false;
  const contaComoUso = (metodo: string, uso?: boolean): boolean => {
    if (uso === false) return false;
    if (uso === true || metodo.toUpperCase() !== 'GET') {
      interagiu = false;
      return true;
    }
    if (!interagiu) return false;
    interagiu = false;
    return true;
  };
  return {
    marcarInteracao: () => {
      interagiu = true;
    },
    contaComoUso,
    cabecalhos: (metodo, uso): Record<string, string> => (contaComoUso(metodo, uso) ? { [CABECALHO_USO]: VALOR_USO } : {}),
  };
}

/** Rastreador do cliente da API do BKO (`apiFetch`). */
export const rastreadorDeUso: RastreadorDeUso = criarRastreadorDeUso();

/** Eventos do usuário que contam como interação (ADR 0079 D2). */
export const EVENTOS_DE_USO = ['pointerdown', 'keydown'] as const;

interface AlvoDeEventos {
  addEventListener(tipo: string, fn: () => void, opcoes?: { capture?: boolean; passive?: boolean }): void;
  removeEventListener(tipo: string, fn: () => void, opcoes?: { capture?: boolean }): void;
}

/**
 * Liga os ouvintes de `pointerdown` e `keydown` (fase de captura, passivos) que alimentam o rastreador. Devolve quem desliga.
 * Sem `window` (servidor), não faz nada. O shell chama uma vez, no layout da área logada.
 */
export function instalarOuvintesDeUso(rastreador: RastreadorDeUso = rastreadorDeUso, alvo?: AlvoDeEventos): () => void {
  const a = alvo ?? (typeof window === 'undefined' ? null : (window as unknown as AlvoDeEventos));
  if (!a) return () => undefined;
  const marcar = () => rastreador.marcarInteracao();
  for (const t of EVENTOS_DE_USO) a.addEventListener(t, marcar, { capture: true, passive: true });
  return () => {
    for (const t of EVENTOS_DE_USO) a.removeEventListener(t, marcar, { capture: true });
  };
}

/** Cabeçalhos do modo cookie (T-0117): pedem o cookie de sessão e provam que a chamada saiu do próprio BKO. */
export const CABECALHOS_SESSAO_WEB: Readonly<Record<string, string>> = Object.freeze({ [CABECALHO_CSRF]: VALOR_CSRF });

/**
 * O mock-api registra o @fastify/cors com os métodos padrão (GET, HEAD, POST): o navegador bloqueia
 * PUT/DELETE vindos de outra origem. Esses métodos passam pelo proxy same-origin do Next
 * (rewrite /api-proxy → NEXT_PUBLIC_API_URL em next.config.ts). Quando a API liberar os métodos
 * no CORS, basta esvaziar este conjunto.
 */
/** vazio: o mock-api libera PUT/DELETE no CORS. O proxy /api-proxy fica disponível caso uma API futura não libere. */
export const PROXIED_METHODS = new Set<string>([]);
export { PROXY_BASE };

/** Base de cada chamada: na API real tudo passa pelo proxy same-origin; na demo, só os métodos de PROXIED_METHODS. */
export function baseDaChamada(metodo: string, modo: ModoApiWeb = MODO_API): string {
  return modo === 'v1' || PROXIED_METHODS.has(metodo) ? PROXY_BASE : API_URL;
}

/** Corpo de erro nos dois formatos (v1 e Fase M). */
export function lerCorpoDeErro(status: number, corpo: unknown): { code: string; message: string; details?: Record<string, unknown> } {
  const b = (corpo && typeof corpo === 'object' ? corpo : {}) as { code?: string; message?: string; details?: Record<string, unknown>; codigo?: string; mensagem?: string; detalhes?: Record<string, unknown> };
  const details = b.detalhes ?? b.details;
  return { code: b.codigo ?? b.code ?? 'http_error', message: b.mensagem ?? b.message ?? `Erro ${status} no servidor.`, ...(details ? { details } : {}) };
}

let renovando: Promise<ResultadoRenovacao> | null = null;

/** Teto da troca do cookie: sem resposta nesse prazo, conta como sem conexão (a sessão fica; T-0117, G2). */
export const TEMPO_LIMITE_RENOVACAO_MS = 15_000;

/** Só estes status dizem "o cookie não vale mais" e encerram a sessão; o resto (5xx, 403 do proxy…) é falha passageira. */
const STATUS_RECUSA_RENOVACAO: readonly number[] = [401, 423];

const MENSAGEM_SERVIDOR_FORA = 'O servidor não respondeu agora. Você continua conectado; tente de novo em instantes.';

/** Trava entre abas (`navigator.locks`): duas abas renovando juntas mandariam o mesmo cookie e a API veria reuso. */
const TRAVA_RENOVACAO = 'macuxi-refresh';

interface TravasDoNavegador {
  request<T>(nome: string, fn: () => Promise<T>): Promise<T>;
}

function travasDoNavegador(): TravasDoNavegador | null {
  const nav = (globalThis as { navigator?: { locks?: TravasDoNavegador } }).navigator;
  return nav?.locks && typeof nav.locks.request === 'function' ? nav.locks : null;
}

/** Uma chamada `POST /api-proxy/auth/<rota>` no modo cookie (o navegador manda o cookie; o corpo vai vazio). */
function chamarSessaoWeb(rota: 'refresh' | 'logout', signal?: AbortSignal): Promise<Response> {
  return fetch(`${PROXY_BASE}/auth/${rota}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...CABECALHOS_SESSAO_WEB },
    body: '{}',
    credentials: 'same-origin',
    cache: 'no-store',
    signal,
  });
}

const textoOuNulo = (v: unknown): string | null => (typeof v === 'string' ? v : null);

async function lerJson(res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch {
    return null; // corpo não é JSON
  }
}

/** ADR 0079: o 401 é o fim da sessão (inatividade ou teto)? Devolve o código e o texto do servidor. */
export function fimDoCorpo(corpo: unknown): FimDaSessao | null {
  const e = lerCorpoDeErro(401, corpo);
  return ehFimDeSessao(e.code) ? { codigo: e.code, mensagem: e.message } : null;
}

/** Uma troca do cookie (já dentro da trava), com o teto de tempo. */
async function trocarCookie(): Promise<ResultadoRenovacao> {
  const semConexao: ResultadoRenovacao = { tipo: 'sem_conexao', mensagem: mensagemSemConexao(MODO_API) };
  const controle = new AbortController();
  const relogio = setTimeout(() => controle.abort(), TEMPO_LIMITE_RENOVACAO_MS);
  try {
    const res = await chamarSessaoWeb('refresh', controle.signal);
    if (STATUS_RECUSA_RENOVACAO.includes(res.status)) {
      // ADR 0079: o refresh de canal web recusa com SESSAO_INATIVA / SESSAO_TETO; o motivo vai ao Entrar
      const fim = res.status === 401 ? fimDoCorpo(await lerJson(res)) : null;
      return fim ? { tipo: 'recusada', fim } : { tipo: 'recusada' };
    }
    if (!res.ok) return { tipo: 'sem_conexao', mensagem: MENSAGEM_SERVIDOR_FORA };
    const r = (await res.json()) as { access_token?: unknown; expira_inatividade_em?: unknown; expira_teto_em?: unknown };
    if (typeof r.access_token !== 'string' || r.access_token === '') return { tipo: 'sem_conexao', mensagem: MENSAGEM_SERVIDOR_FORA };
    updateTokens(r.access_token);
    // ADR 0079 D5: o refresh web devolve as expirações no corpo (rota pública, sem os cabeçalhos)
    guardarExpiracoesDaSessao(
      expiracoesNoRelogioLocal(
        { expira_inatividade_em: textoOuNulo(r.expira_inatividade_em), expira_teto_em: textoOuNulo(r.expira_teto_em) },
        res.headers.get('date'),
        Date.now(),
      ),
    );
    return { tipo: 'renovada', token: r.access_token };
  } catch {
    // falha do fetch (sem rede) ou tempo esgotado (abort): o cookie pode ainda valer
    return semConexao;
  } finally {
    clearTimeout(relogio);
  }
}

/**
 * API real (T-0117): troca o cookie de renovação por um acesso novo (a API gira o cookie). Uma troca por vez nesta aba e, com
 * `navigator.locks`, entre as abas: a 2ª aba, depois da trava, já manda o cookie girado pela 1ª. Só 401/423 são `recusada`;
 * rede, tempo esgotado e servidor fora são `sem_conexao` (a sessão fica).
 */
export function renovarSessaoWeb(): Promise<ResultadoRenovacao> {
  if (MODO_API !== 'v1') return Promise.resolve({ tipo: 'recusada' });
  renovando ??= (async () => {
    try {
      const travas = travasDoNavegador();
      return await (travas ? travas.request(TRAVA_RENOVACAO, trocarCookie) : trocarCookie());
    } catch {
      return { tipo: 'sem_conexao', mensagem: mensagemSemConexao(MODO_API) } satisfies ResultadoRenovacao;
    } finally {
      renovando = null;
    }
  })();
  return renovando;
}

/** Atalho de `renovarSessaoWeb`: o acesso novo, ou `null` (recusada ou sem conexão). */
export async function renovarAcesso(): Promise<string | null> {
  const r = await renovarSessaoWeb();
  return r.tipo === 'renovada' ? r.token : null;
}

// aba nova ou F5 depois de fechar a aba: a sessão se restaura pelo cookie (só na API real)
registrarRenovador(MODO_API === 'v1' ? renovarSessaoWeb : null);

/**
 * Sai (T-0117): limpa a sessão no navegador (todas as abas) e, na API real, revoga a família do refresh no servidor e apaga o
 * cookie (`POST /auth/logout` no modo cookie). Melhor esforço: sem rede, a sessão local sai do mesmo jeito.
 */
export async function encerrarSessaoWeb(): Promise<void> {
  clearSession();
  if (MODO_API !== 'v1') return;
  try {
    await chamarSessaoWeb('logout');
  } catch {
    // sem rede: o cookie vence sozinho e o servidor recusa na próxima vez
  }
}

export function buildUrl(path: string, query?: Query, base: string = API_URL): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(query ?? {})) {
    if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
  }
  const s = qs.toString();
  return `${base}${path}${s ? `?${s}` : ''}`;
}

/** Contexto da sessão do portal (`super_admin`) injetado pelo shell quando não há sessão BKO comum. */
export interface ContextoPlataformaWeb {
  token: string;
  tenantId: string;
  renovar: () => Promise<string | null>;
  aoExpirar?: () => void;
}

export type ProvedorContextoPlataforma = () => ContextoPlataformaWeb | null;

let provedorContextoPlataforma: ProvedorContextoPlataforma | null = null;

/**
 * Registra (ou limpa com `null`) o provedor de contexto de plataforma (`super_admin`) usado pelo `apiFetch`.
 * Quando não houver token BKO comum e o provedor retornar `token` + `tenantId`, o `apiFetch` envia
 * `Authorization: Bearer <token>` e `x-macuxi-tenant: <tenantId>` e, em 401, tenta `renovar()` uma vez
 * (chamando `aoExpirar?.()` em caso de falha, sem acionar o refresh do BKO comum).
 */
export function registrarContextoPlataforma(provedor: ProvedorContextoPlataforma | null): void {
  provedorContextoPlataforma = provedor;
}

function contextoPlataformaAtivo(): ContextoPlataformaWeb | null {
  const ctx = provedorContextoPlataforma?.() ?? null;
  if (!ctx || !ctx.token || !ctx.tenantId) return null;
  return ctx;
}

async function executarApiFetch(
  path: string,
  opts: RequestOptions,
  repetida: boolean,
  ctxPlataformaOverride?: ContextoPlataformaWeb,
): Promise<Response> {
  const headers: Record<string, string> = {};
  const token = opts.semToken ? null : getToken();
  const ctxPlataforma = token || opts.semToken ? null : (ctxPlataformaOverride ?? contextoPlataformaAtivo());
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  } else if (ctxPlataforma) {
    headers.Authorization = `Bearer ${ctxPlataforma.token}`;
    headers[CABECALHO_TENANT_PLATAFORMA] = ctxPlataforma.tenantId;
  }
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts.sessaoWeb && MODO_API === 'v1') Object.assign(headers, CABECALHOS_SESSAO_WEB);
  const method = opts.method ?? 'GET';
  // ADR 0079 D2: só chamada com sessão na API real conta como uso (o refresh e o logout vão por `chamarSessaoWeb`, sem o
  // cabeçalho; na demo, cabeçalho próprio pediria pré-voo de CORS ao mock-api)
  const uso = (token !== null || ctxPlataforma !== null) && MODO_API === 'v1' && rastreadorDeUso.contaComoUso(method, opts.uso);
  if (uso) headers[CABECALHO_USO] = VALOR_USO;
  let res: Response;
  try {
    res = await fetch(buildUrl(path, opts.query, baseDaChamada(method)), {
      method,
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: opts.signal,
      cache: 'no-store',
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e;
    throw new ApiRequestError(0, 'network', mensagemSemConexao(MODO_API));
  }
  if (token) guardarExpiracoesDaSessao(lerExpiracoesDaResposta(res.headers, Date.now()));
  if (!res.ok) {
    const corpo = await lerJson(res);
    const e = lerCorpoDeErro(res.status, corpo);
    if (res.status === 401 && token) {
      // ADR 0079: sessão encerrada por inatividade ou teto não tenta renovar; o Entrar mostra a mensagem
      const fim = fimDoCorpo(corpo);
      if (fim) {
        clearSession(fim);
        throw new ApiRequestError(401, fim.codigo, fim.mensagem);
      }
      // 401 com sessão: tenta o refresh uma vez e repete a chamada; sem conexão na troca, a sessão fica (só 401/423 encerram)
      if (!repetida && !path.startsWith('/auth/')) {
        const r = await renovarSessaoWeb();
        // a repetição leva o mesmo uso (o 1º envio foi recusado antes de o servidor marcar)
        if (r.tipo === 'renovada') return executarApiFetch(path, { ...opts, uso }, true);
        if (r.tipo === 'sem_conexao' && MODO_API === 'v1') throw new ApiRequestError(0, 'network', r.mensagem);
        if (r.tipo === 'recusada' && r.fim) {
          clearSession(r.fim);
          throw new ApiRequestError(401, r.fim.codigo, r.fim.mensagem);
        }
      }
      clearSession();
    } else if (res.status === 401 && ctxPlataforma) {
      // Sessão do portal (super_admin): renova exclusivamente via provedor, sem acionar refresh/clear do BKO comum
      const fim = fimDoCorpo(corpo);
      if (fim) {
        ctxPlataforma.aoExpirar?.();
        throw new ApiRequestError(401, fim.codigo, fim.mensagem);
      }
      if (!repetida && !path.startsWith('/auth/') && !path.startsWith('/plataforma/auth/')) {
        let novoToken: string | null = null;
        try {
          novoToken = await ctxPlataforma.renovar();
        } catch {
          novoToken = null;
        }
        if (typeof novoToken === 'string' && novoToken.length > 0) {
          return executarApiFetch(path, { ...opts, uso }, true, { ...ctxPlataforma, token: novoToken });
        }
      }
      ctxPlataforma.aoExpirar?.();
    }
    throw new ApiRequestError(res.status, e.code, e.message, e.details);
  }
  return res;
}

/** fetch com token e tratamento de erro; devolve o Response cru (útil para CSV). */
export async function apiFetch(path: string, opts: RequestOptions = {}, repetida = false): Promise<Response> {
  return executarApiFetch(path, opts, repetida);
}

export async function api<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const res = await apiFetch(path, opts);
  return (await res.json()) as T;
}

export const MENSAGEM_FORMATO_INESPERADO = 'Os dados chegaram num formato inesperado. Atualize a página; se continuar, avise o suporte.';
export const MENSAGEM_ERRO_PADRAO = 'Algo deu errado. Tente de novo.';

/** Texto que não é frase para o usuário: JSON (lista de problemas do Zod), pilha ou vazio (T-0059, R-20261102-091519). */
function ehTextoTecnico(m: string): boolean {
  const t = m.trim();
  return t === '' || t.startsWith('[') || t.startsWith('{') || /\n\s+at\s/.test(t);
}

/**
 * Frase para a tela a partir de um erro. Nunca devolve JSON de validação nem pilha: erro de formato (ZodError) vira
 * `MENSAGEM_FORMATO_INESPERADO` e o detalhe vai só para o console.
 */
export function errorMessage(e: unknown): string {
  if (e instanceof ApiRequestError) return ehTextoTecnico(e.message) ? MENSAGEM_ERRO_PADRAO : e.message;
  if (e instanceof Error) {
    if (e.name === 'ZodError' || ehTextoTecnico(e.message)) {
      console.error(e);
      return e.name === 'ZodError' ? MENSAGEM_FORMATO_INESPERADO : MENSAGEM_ERRO_PADRAO;
    }
    return e.message;
  }
  return MENSAGEM_ERRO_PADRAO;
}

/** Nome do arquivo no Content-Disposition (attachment; filename="rv_2026-10.csv"). */
export function filenameFromDisposition(header: string | null, fallback: string): string {
  if (!header) return fallback;
  const star = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (star?.[1]) return decodeURIComponent(star[1]);
  const plain = /filename="?([^";]+)"?/i.exec(header);
  return plain?.[1] ?? fallback;
}

/** Baixa um Blob no navegador. */
export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
