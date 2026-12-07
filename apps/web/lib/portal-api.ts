/**
 * Cliente HTTP do portal `config.` (T-0087; T-0093, ADR 0031). Separado do cliente do BKO (`@macuxi/platform-sdk/web`), que guarda o
 * token do tenant no `localStorage`: aqui o token é o de plataforma, no `sessionStorage` (`lib/portal-sessao.ts`).
 * - Chamada pelo proxy same-origin (`/api-proxy`), com `Authorization: Bearer` e, nas rotas de módulo, `x-macuxi-tenant`.
 * - Antes de cada chamada autenticada: token perto do fim → renova (uma renovação por vez); vencido → limpa e manda entrar.
 * - 401 numa rota autenticada → limpa a sessão (a guarda leva a `/entrar`); com `SESSAO_INATIVA`/`SESSAO_TETO` (T-0211, ADR
 *   0079), guarda o motivo para o Entrar.
 * - Uso da sessão (ADR 0079 D2): `x-macuxi-uso: 1` nos métodos diferentes de `GET` e no primeiro `GET` depois de um clique ou
 *   tecla (`rastreadorDoPortal`); nunca no `renovar` nem nas consultas automáticas (`uso: false`). As expirações dos
 *   cabeçalhos `x-macuxi-expira-*` vão para `guardarExpiracoesDoPortal` (aviso "Sua sessão vai expirar").
 * - Admin do cliente: 403 `EMPRESA_NAO_PERMITIDA` e 409 `EMPRESA_NAO_ESCOLHIDA` → a guarda leva à "Escolha a empresa" (ou à
 *   entrada, com 1 empresa só): `desvioDoErro` em `lib/portal-sessao.ts`.
 * - Nada vai ao `console`: nem e-mail, nem senha, nem token, nem o corpo do erro.
 * - Modo falso (`NEXT_PUBLIC_PORTAL_FALSO=1`, só fora de produção): as mesmas chamadas respondidas no navegador por
 *   `lib/portal-falso.ts`, contra os mesmos schemas, para navegar o fluxo antes de as rotas reais chegarem.
 */
import { CABECALHO_TENANT_PLATAFORMA, CABECALHO_USO, ehFimDeSessao, lerExpiracoesDaResposta, PROXY_BASE, SessaoAtivaPortalSchema, SessaoPortalSchema, VALOR_USO, type SessaoAtivaPortal } from '@macuxi/platform-sdk';
import { criarRastreadorDeUso, downloadBlob, filenameFromDisposition } from '@macuxi/platform-sdk/web';

import { ROTAS_PORTAL, ROTAS_PUBLICAS_PORTAL } from './portal-rotas';
import {
  assinarExpiracoesDoPortal,
  desvioDoErro,
  encerrarSessaoPortal,
  estadoDaSessao,
  expiracoesDoPortal,
  fimPeloRelogioDoPortal,
  guardarAvisoPortal,
  guardarEmpresaIndisponivel,
  guardarExpiracoesDoPortal,
  geracaoDaSessaoPortal,
  lerSessaoPortal,
  limparSessaoPortal,
  marcarSaidaPedida,
  pedirDesvioPortal,
  salvarSessaoPortal,
  sessaoSemEmpresa,
  type SessaoPortal,
} from './portal-sessao';
import type { PortaDaSessao, ResultadoDaSessao } from './vigia-sessao';

export const MODO_PORTAL_FALSO = process.env.NEXT_PUBLIC_PORTAL_FALSO === '1' && process.env.NODE_ENV !== 'production';

export const MENSAGEM_SEM_CONEXAO = 'Sem conexão com o servidor. Confira a internet e tente de novo.';
/** Aviso da entrada quando a guarda manda para cá (spec docs/design/portal-entrar.md §4). */
export const MENSAGEM_SESSAO_TERMINOU = 'Sua sessão terminou. Entre de novo.';
export const MENSAGEM_FORMATO = 'A resposta do servidor veio num formato inesperado. Atualize a página; se continuar, avise o suporte.';
export const MENSAGEM_PADRAO = 'Algo deu errado. Tente de novo; se continuar, avise o suporte.';
/** 503 do portal: faltam os segredos no servidor (quem resolve é quem opera o deploy; R-20261106-023316 🟡 3). */
export const MENSAGEM_PORTAL_SEM_SEGREDOS = 'Faltam os segredos do portal neste servidor. Confira as chaves da plataforma no deploy deste ambiente.';

/** 401 da troca de senha do super-admin com a senha atual errada (`CODIGOS_PORTAL.credenciais`): não é fim de sessão. */
const CODIGO_SENHA_ATUAL_ERRADA = 'CREDENCIAIS_INVALIDAS';

export class ErroPortal extends Error {
  constructor(
    readonly status: number,
    readonly codigo: string,
    message: string,
    readonly detalhes?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'ErroPortal';
  }
}

/** Frase para a tela. Texto técnico (JSON, pilha, vazio) vira a mensagem padrão. */
export function mensagemDoErro(e: unknown, padrao = MENSAGEM_PADRAO): string {
  const m = e instanceof Error ? e.message.trim() : '';
  if (!m || m.startsWith('{') || m.startsWith('[') || /\n\s+at\s/.test(m)) return padrao;
  return e instanceof ErroPortal ? m : padrao;
}

/** Corpo de erro da API (`{ codigo, mensagem, detalhes }`, ADR 0008) ou `null`. */
export function lerErroDaApi(status: number, corpo: unknown): ErroPortal {
  const b = (corpo && typeof corpo === 'object' ? corpo : {}) as { codigo?: unknown; mensagem?: unknown; detalhes?: unknown };
  const codigo = typeof b.codigo === 'string' ? b.codigo : `http_${status}`;
  const mensagem = typeof b.mensagem === 'string' && b.mensagem.trim() ? b.mensagem : MENSAGEM_PADRAO;
  const detalhes = b.detalhes && typeof b.detalhes === 'object' ? (b.detalhes as Record<string, unknown>) : undefined;
  return new ErroPortal(status, codigo, mensagem, detalhes);
}

// ---------------------------------------------------------------------------------------------------------------- uso

/** Rastreador de uso do portal (ADR 0079 D2): alimentado pelos ouvintes do `VigiaDeSessao` na área logada. */
export const rastreadorDoPortal = criarRastreadorDeUso();

// ---------------------------------------------------------------------------------------------------------------- transporte

type Metodo = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

/** Timeouts amplos (>= 180 s) para operações longas de Banco de Dados em `/config/banco-dados` (ADR 0091). */
export const TIMEOUTS_BANCO_PORTAL_MS = {
  testar: 45_000,
  inspecionar: 45_000,
  preparar: 180_000,
  copiar: 45_000,
  ativar: 180_000,
  reverter: 180_000,
} as const;

/** Resolve o timeout aplicável à rota do portal (garante >= 180 s em preparar, ativar e reverter). */
export function timeoutDaRotaPortal(caminho: string, explicito?: number): number | undefined {
  if (typeof explicito === 'number' && Number.isFinite(explicito) && explicito > 0) return explicito;
  const base = caminho.split('?')[0] ?? caminho;
  if (base === ROTAS_PORTAL.bancoPreparar) return TIMEOUTS_BANCO_PORTAL_MS.preparar;
  if (base === ROTAS_PORTAL.bancoAtivar) return TIMEOUTS_BANCO_PORTAL_MS.ativar;
  if (base === ROTAS_PORTAL.bancoReverter) return TIMEOUTS_BANCO_PORTAL_MS.reverter;
  if (base === ROTAS_PORTAL.bancoTestar) return TIMEOUTS_BANCO_PORTAL_MS.testar;
  if (base === ROTAS_PORTAL.bancoInspecionar) return TIMEOUTS_BANCO_PORTAL_MS.inspecionar;
  if (base === ROTAS_PORTAL.bancoCopiar) return TIMEOUTS_BANCO_PORTAL_MS.copiar;
  return undefined;
}

async function transportar(
  metodo: Metodo,
  caminho: string,
  corpo: unknown,
  cabecalhos: Record<string, string>,
  timeoutMs?: number,
): Promise<Response> {
  if (MODO_PORTAL_FALSO) {
    const { responderFalso } = await import('./portal-falso');
    return responderFalso(metodo, caminho, corpo, cabecalhos);
  }
  const limite = timeoutDaRotaPortal(caminho, timeoutMs);
  const controller = limite ? new AbortController() : null;
  const timer = controller && limite ? setTimeout(() => controller.abort(), limite) : null;
  try {
    return await fetch(`${PROXY_BASE}${caminho}`, {
      method: metodo,
      headers: cabecalhos,
      // bytes crus (a logo, T-0182) vão como estão; o resto, em JSON
      body: corpo === undefined ? undefined : corpo instanceof Blob ? corpo : JSON.stringify(corpo),
      cache: 'no-store',
      credentials: 'omit',
      ...(controller ? { signal: controller.signal } : {}),
    });
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function comQuery(caminho: string, query?: Record<string, string | number | boolean | undefined | null>): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
  const s = qs.toString();
  return s ? `${caminho}?${s}` : caminho;
}

// ---------------------------------------------------------------------------------------------------------------- sessão

async function lerCorpoJson(res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch {
    return null; // corpo não é JSON
  }
}

/** Código do fim da sessão (`SESSAO_INATIVA`/`SESSAO_TETO`) num 401, ou `null`. */
function fimDoErro(e: ErroPortal) {
  return e.status === 401 && ehFimDeSessao(e.codigo) ? e.codigo : null;
}

type Troca = { sessao: SessaoPortal | null; resultado: ResultadoDaSessao };

/**
 * `POST` de sessão do portal com o token no `Authorization` (`renovar`, que não conta como uso, e `continuar`, que conta;
 * ADR 0079 D5): a sessão nova substitui a atual. Recusada (401/403) = a sessão acaba, com o motivo no fim por inatividade ou
 * teto; outro erro ou sem rede = a sessão fica.
 */
async function trocarSessao(rota: string, uso: boolean): Promise<Troca> {
  const atual = lerSessaoPortal();
  if (!atual) return { sessao: null, resultado: { tipo: 'fim', fim: null } };
  const geracao = geracaoDaSessaoPortal();
  const cabecalhos: Record<string, string> = { Authorization: `Bearer ${atual.token}` };
  if (uso) cabecalhos[CABECALHO_USO] = VALOR_USO;
  let res: Response;
  try {
    res = await transportar('POST', rota, undefined, cabecalhos);
  } catch {
    return { sessao: null, resultado: { tipo: 'sem_conexao' } };
  }
  const corpo = await lerCorpoJson(res);
  if (geracao !== geracaoDaSessaoPortal()) return { sessao: null, resultado: { tipo: 'fim', fim: null } };
  if (!res.ok) {
    const erro = lerErroDaApi(res.status, corpo);
    if (res.status !== 401 && res.status !== 403) return { sessao: null, resultado: { tipo: 'sem_conexao' } };
    const fim = fimDoErro(erro);
    encerrarSessaoPortal(fim);
    return { sessao: null, resultado: { tipo: 'fim', fim: fim ? { codigo: fim, mensagem: erro.message } : null } };
  }
  const nova = SessaoPortalSchema.safeParse(corpo);
  if (!nova.success) return { sessao: null, resultado: { tipo: 'sem_conexao' } };
  salvarSessaoPortal(nova.data, undefined, res.headers.get('date'));
  return { sessao: nova.data, resultado: { tipo: 'viva' } };
}

let renovando: Promise<Troca> | null = null;

function renovar(): Promise<Troca> {
  renovando ??= trocarSessao(ROTAS_PORTAL.renovar, false).finally(() => {
    renovando = null;
  });
  return renovando;
}

/** `POST /plataforma/auth/renovar` (uma por vez; não conta como uso). Recusada = sessão encerrada. */
export async function renovarSessaoPortal(): Promise<SessaoPortal | null> {
  return (await renovar()).sessao;
}

/** "Continuar" do aviso (ADR 0079 D5): `POST /plataforma/auth/continuar`, que conta como uso e devolve a sessão com o token novo. */
export async function continuarSessaoPortal(): Promise<ResultadoDaSessao> {
  // uma renovação em curso troca o token: o "Continuar" espera e usa o novo
  if (renovando) await renovando;
  return (await trocarSessao(ROTAS_PORTAL.continuar, true)).resultado;
}

/** Porta do vigia no portal: confere pelo `renovar` (sem uso) e continua pelo `continuar`; o fim leva ao Entrar com o motivo. */
export const PORTA_DA_SESSAO_PORTAL: PortaDaSessao = {
  expiracoes: expiracoesDoPortal,
  assinar: assinarExpiracoesDoPortal,
  conferir: async () => (await renovar()).resultado,
  continuar: continuarSessaoPortal,
  encerrar: (fim) => encerrarSessaoPortal(fim?.codigo ?? null),
};

async function tokenDaSessao(): Promise<string> {
  const s = lerSessaoPortal();
  const estado = estadoDaSessao(s, Date.now());
  if (estado === 'ausente' || estado === 'expirada' || !s) {
    if (s) encerrarSessaoPortal(fimPeloRelogioDoPortal(s, Date.now()));
    throw new ErroPortal(401, 'SESSAO_EXPIRADA', MENSAGEM_SESSAO_TERMINOU);
  }
  if (estado === 'renovar') {
    const nova = await renovarSessaoPortal();
    if (nova) return nova.token;
    if (lerSessaoPortal()?.token !== s.token || estadoDaSessao(s, Date.now()) === 'expirada') throw new ErroPortal(401, 'SESSAO_EXPIRADA', MENSAGEM_SESSAO_TERMINOU);
  }
  return s.token;
}

/** Sai: revoga a sessão no servidor (melhor esforço) e limpa a aba. */
export async function sairDoPortal(): Promise<void> {
  const s = lerSessaoPortal();
  // saída pedida: a guarda não mostra "Sua sessão terminou" nem guarda a página para voltar
  marcarSaidaPedida();
  limparSessaoPortal();
  if (!s) return;
  try {
    await transportar('POST', ROTAS_PORTAL.sair, undefined, { Authorization: `Bearer ${s.token}` });
  } catch {
    // sem rede: o token vence sozinho em 15 min
  }
}

// ---------------------------------------------------------------------------------------------------------------- chamadas

export interface OpcoesChamada<T> {
  metodo?: Metodo;
  corpo?: unknown;
  /** Tenant em que o super-admin age (rotas de módulo com `superAdmin`). */
  tenant?: string;
  query?: Record<string, string | number | boolean | undefined | null>;
  /** Schema da resposta (Zod do contrato): formato diferente = `ErroPortal` com mensagem amigável. */
  schema?: { safeParse(x: unknown): { success: true; data: T } | { success: false } };
  /** ADR 0079 D2: `false` nas consultas automáticas (não contam como uso); ausente = a regra do `rastreadorDoPortal`. */
  uso?: boolean;
  /** Timeout explícito em ms para operações longas (ex.: preparar/ativar/reverter banco >= 180 s). */
  timeoutMs?: number;
}

type OpcoesEnvio = {
  metodo: Metodo;
  corpo?: unknown;
  tenant?: string;
  query?: OpcoesChamada<unknown>['query'];
  uso?: boolean;
  timeoutMs?: number;
};

async function enviar(caminho: string, o: OpcoesEnvio): Promise<Response> {
  const publica = ROTAS_PUBLICAS_PORTAL.includes(caminho);
  const geracao = geracaoDaSessaoPortal();
  const cabecalhos: Record<string, string> = {};
  if (o.corpo !== undefined) cabecalhos['Content-Type'] = o.corpo instanceof Blob ? o.corpo.type || 'application/octet-stream' : 'application/json';
  if (!publica) {
    cabecalhos.Authorization = `Bearer ${await tokenDaSessao()}`;
    Object.assign(cabecalhos, rastreadorDoPortal.cabecalhos(o.metodo, o.uso));
  }
  if (o.tenant) cabecalhos[CABECALHO_TENANT_PLATAFORMA] = o.tenant;
  let res: Response;
  try {
    res = await transportar(o.metodo, comQuery(caminho, o.query), o.corpo, cabecalhos, o.timeoutMs);
  } catch {
    throw new ErroPortal(0, 'sem_conexao', MENSAGEM_SEM_CONEXAO);
  }
  if (!publica && geracao !== geracaoDaSessaoPortal()) throw new ErroPortal(401, 'SESSAO_EXPIRADA', MENSAGEM_SESSAO_TERMINOU);
  if (!publica) guardarExpiracoesDoPortal(lerExpiracoesDaResposta(res.headers, Date.now()));
  if (!res.ok) {
    const erro = lerErroDaApi(res.status, await lerCorpoJson(res));
    // a própria escolha (POST auth/empresa) trata o 403 na tela: só o 401 muda a sessão; na troca de senha (ADR
    // 0075), o 401 de senha atual errada é da gaveta e a sessão segue
    const senhaAtualErrada = caminho === ROTAS_PORTAL.trocarSenha && erro.codigo === CODIGO_SENHA_ATUAL_ERRADA;
    if (!publica && !senhaAtualErrada && geracao === geracaoDaSessaoPortal()) desviarPeloErro(erro, caminho === ROTAS_PORTAL.escolherEmpresa, o.tenant);
    throw erro;
  }
  return res;
}

/**
 * Rota autenticada com erro de sessão ou de empresa: 401 limpa a sessão (a guarda leva à entrada); 403/409 de empresa do admin do
 * cliente pedem à guarda a "Escolha a empresa" (2+) ou a entrada com aviso (1 empresa: a sessão acaba). No 403 com 2+, a empresa
 * da chamada sai da sessão (quando o resto ainda é sessão válida) e vai para a Escolha tirá-la da lista e dizer o nome: sem isso ela
 * ficava como "Atual" e levava de volta à página do 403 (R-20261107-174216 🟡 2).
 */
function desviarPeloErro(e: ErroPortal, soSessao: boolean, tenant: string | undefined) {
  if (e.status === 401) {
    // T-0211: o fim por inatividade ou teto leva o motivo ao Entrar
    encerrarSessaoPortal(fimDoErro(e));
    return;
  }
  if (soSessao) return;
  const s = lerSessaoPortal();
  const d = desvioDoErro(s, e.status, e.codigo, tenant);
  if (!d) return;
  if (d.empresa && s) {
    guardarEmpresaIndisponivel(d.empresa);
    const sem = sessaoSemEmpresa(s, d.empresa.id);
    if (sem) salvarSessaoPortal(sem);
  } else if (d.aviso) guardarAvisoPortal(d.aviso);
  if (d.para === 'entrar') {
    // não é "sessão terminou": a guarda não guarda volta nem mostra esse aviso; a entrada mostra o da empresa
    marcarSaidaPedida();
    limparSessaoPortal();
    return;
  }
  pedirDesvioPortal(d);
}

/** Chamada JSON do portal. 204 = `undefined`. Corpo `Blob` (a logo, T-0182) vai em bytes crus, com o tipo do arquivo. */
export async function chamarPortal<T = unknown>(caminho: string, o: OpcoesChamada<T> = {}): Promise<T> {
  const res = await enviar(caminho, {
    metodo: o.metodo ?? 'GET',
    corpo: o.corpo,
    tenant: o.tenant,
    query: o.query,
    uso: o.uso,
    timeoutMs: o.timeoutMs,
  });
  if (res.status === 204) return undefined as T;
  return lerResposta(res, o.schema);
}

/** v1.0.49 (PR2 #1026): consulta a sessão ativa do portal (`ultima_empresa_id` + fallback pt-BR para super-admin). */
export async function sessaoAtivaPortal(): Promise<SessaoAtivaPortal | null> {
  if (MODO_PORTAL_FALSO) return null;
  return chamarPortal<SessaoAtivaPortal>(ROTAS_PORTAL.sessao, {
    metodo: 'GET',
    schema: SessaoAtivaPortalSchema,
    uso: false,
  });
}

/** v1.0.49 (PR2 #1026): persiste `ultima_empresa_id` do super-admin no servidor; no modo falso é no-op. */
export async function atualizarEmpresaAtualPortal(tenantId: string): Promise<void> {
  if (MODO_PORTAL_FALSO) return;
  await chamarPortal<unknown>(ROTAS_PORTAL.empresaAtual, {
    metodo: 'PATCH',
    corpo: { tenant_id: tenantId },
    uso: true,
  });
}

/** Corpo JSON da resposta, conferido pelo schema quando houver. */
async function lerResposta<T>(res: Response, schema: OpcoesChamada<T>['schema']): Promise<T> {
  let json: unknown;
  try {
    json = await res.json();
  } catch {
    throw new ErroPortal(0, 'formato_inesperado', MENSAGEM_FORMATO);
  }
  if (!schema) return json as T;
  const p = schema.safeParse(json);
  if (!p.success) throw new ErroPortal(0, 'formato_inesperado', MENSAGEM_FORMATO);
  return p.data;
}

/** Bytes de uma rota autenticada como `Blob` (o print do diagnóstico, T-0158), sem baixar: a tela mostra e abre em outra aba. */
export async function blobDoPortal(caminho: string): Promise<Blob> {
  const res = await enviar(caminho, { metodo: 'GET' });
  return res.blob();
}

/**
 * Baixa um documento público (sem token nem tenant), pelo caminho same-origin do `next.config.ts`: o OpenAPI do Hub (`OPENAPI_HUB`)
 * e o guia da API em PDF (`GUIA_PDF_HUB`). No modo falso, `documentoPublicoFalso` responde um PDF e um OpenAPI de exemplo.
 */
export async function baixarDocumentoPublico(viaProxy: string, nomePadrao: string): Promise<void> {
  let res: Response;
  try {
    res = MODO_PORTAL_FALSO ? (await import('./portal-falso')).documentoPublicoFalso(viaProxy) : await fetch(viaProxy, { method: 'GET', cache: 'no-store', credentials: 'omit' });
  } catch {
    throw new ErroPortal(0, 'sem_conexao', MENSAGEM_SEM_CONEXAO);
  }
  if (!res.ok) {
    let corpo: unknown = null;
    try {
      corpo = await res.json();
    } catch {
      // corpo não é JSON
    }
    throw lerErroDaApi(res.status, corpo);
  }
  downloadBlob(await res.blob(), filenameFromDisposition(res.headers.get('content-disposition'), nomePadrao));
}

/**
 * Baixa o Guia do Conector em PDF com o link real de download embutido (T-0235):
 * - Em produção, chama o proxy autenticado do portal (`ROTAS_PORTAL.guiaConectorPdf`), que busca o link temporário
 *   na API (`POST /v1/integracao/conector/download`) e monta o PDF server-side com o link clicável + passo a passo.
 * - No modo falso, consulta `ROTAS_PORTAL.conectorDownload` pelo `responderFalso` e gera o mesmo PDF no navegador.
 */
export async function baixarGuiaConectorPdf(tenant: string, fuso?: string): Promise<void> {
  if (MODO_PORTAL_FALSO) {
    const [{ LinkDownloadConectorSchema }, { gerarPdfGuiaConector, NOME_ARQUIVO_GUIA_CONECTOR }] = await Promise.all([
      import('@macuxi/integracao/contracts'),
      import('@macuxi/integracao/web'),
    ]);
    let link = null;
    try {
      link = await chamarPortal(ROTAS_PORTAL.conectorDownload, {
        metodo: 'POST',
        tenant,
        corpo: {},
        schema: LinkDownloadConectorSchema,
      });
    } catch (e) {
      if (!(e instanceof ErroPortal && (e.status === 404 || e.status === 501 || e.status === 503))) throw e;
    }
    const bytes = gerarPdfGuiaConector({ link, fuso });
    const copia = new Uint8Array(bytes.byteLength);
    copia.set(bytes);
    downloadBlob(new Blob([copia.buffer], { type: 'application/pdf' }), NOME_ARQUIVO_GUIA_CONECTOR);
    return;
  }
  const res = await enviar(ROTAS_PORTAL.guiaConectorPdf, {
    metodo: 'GET',
    tenant,
    query: fuso ? { fuso } : undefined,
  });
  downloadBlob(await res.blob(), filenameFromDisposition(res.headers.get('content-disposition'), 'macuxi-guia-conector-v1.pdf'));
}

/** ADR 0092 (Modo 3): baixa o script pronto `views-winthor.sql` (12 views Oracle somente leitura) com `x-macuxi-tenant`. */
export async function baixarViewsWinthorSql(tenant: string): Promise<void> {
  const res = await enviar(ROTAS_PORTAL.compatViewsWinthorSql, {
    metodo: 'GET',
    tenant,
  });
  downloadBlob(await res.blob(), filenameFromDisposition(res.headers.get('content-disposition'), 'views-winthor.sql'));
}

/** O que a tela mostra, ao lado do controle, quando a rota ainda não existe neste servidor (RD-0288: um texto só). */
export const TEXTO_INDISPONIVEL = 'Ainda não disponível neste servidor.';

/**
 * 404 de rota que ainda não existe neste servidor (N1/N2 da nuvem antes do merge): a tela mostra `TEXTO_INDISPONIVEL`. A API responde
 * `NAO_ENCONTRADO` para rota desconhecida (apps/api/src/app.ts); 404 de recurso tem código próprio (`LOTE_NAO_ENCONTRADO`...).
 */
export function ehRotaAusente(e: unknown): boolean {
  return e instanceof ErroPortal && e.status === 404 && (e.codigo === 'NAO_ENCONTRADO' || e.codigo === 'http_404');
}
