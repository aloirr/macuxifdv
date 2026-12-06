/**
 * Porta HTTP de saída para a API REST Central do Macuxi ERP (ADR 0089 §3.1, RN-INT-28).
 *
 * Em produção utiliza obrigatoriamente `@macuxi/platform-sdk/http-saida` (HTTPS, anti-SSRF contra IPs privados/loopback/
 * link-local/metadados, proteção contra DNS rebinding, sem redirecionamento entre hosts). Testes injetam `PortaHttpErp`
 * diretamente para simular respostas 2xx/401/403/409/422/429/5xx sem rede real.
 *
 * Nunca loga nem inclui chave de API, cabeçalhos sensíveis ou corpo bruto de erro nas mensagens.
 */
import { gzipSync } from 'node:zlib';
import { CABECALHOS_API_REST_FDV } from '@macuxi/platform-sdk';
import {
  criarClienteHttpSaida,
  ErroHttpSaida,
  type ClienteHttpSaida,
  type OpcoesClienteHttpSaida,
} from '@macuxi/platform-sdk/http-saida';
import { normalizarUrlBaseErp } from '../domain';

export interface RequisicaoHttpErp {
  readonly metodo: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  readonly url: string;
  readonly cabecalhos: Readonly<Record<string, string>>;
  readonly corpo?: string | Uint8Array;
  readonly chaveLimite?: string;
}

export interface RespostaHttpErp {
  readonly status: number;
  readonly cabecalhos: Readonly<Record<string, string | string[] | undefined>>;
  readonly corpoTexto: string;
}

/** Porta HTTP injetável usada pelo teste de conexão e pelo consumidor REST do Macuxi ERP. */
export type PortaHttpErp = (req: RequisicaoHttpErp) => Promise<RespostaHttpErp>;

/** Cria a porta HTTP de produção baseada no cliente anti-SSRF `@macuxi/platform-sdk/http-saida` (`RN-INT-28`). */
export function criarPortaHttpErpPadrao(opcoes?: OpcoesClienteHttpSaida): PortaHttpErp {
  const cliente: ClienteHttpSaida = criarClienteHttpSaida(opcoes);
  return async (req) => {
    const res = await cliente.requisitar({
      url: req.url,
      metodo: req.metodo,
      cabecalhos: { ...req.cabecalhos },
      ...(req.corpo !== undefined ? { corpo: req.corpo } : {}),
      ...(req.chaveLimite ? { chaveLimite: req.chaveLimite } : {}),
    });
    return {
      status: res.status,
      cabecalhos: res.cabecalhos,
      corpoTexto: res.corpo.toString('utf8'),
    };
  };
}

export interface ResultadoChamadaApiErp {
  readonly ok: boolean;
  readonly status: number | null;
  readonly cabecalhos: Readonly<Record<string, string | string[] | undefined>>;
  readonly json: unknown;
  /** Código estruturado devolvido no envelope de erro do ERP (`codigo`), sem ecoar o corpo inteiro. */
  readonly codigoErroErp: string | null;
  /** Código técnico de falha de rede/SSRF (`ErroHttpSaida.codigo`), quando não houve resposta HTTP. */
  readonly codigoErroRede: string | null;
}

function extrairCodigoSeguro(json: unknown): string | null {
  if (!json || typeof json !== 'object' || Array.isArray(json)) return null;
  const codigo = (json as Record<string, unknown>).codigo;
  if (typeof codigo !== 'string') return null;
  const limpo = codigo.trim().slice(0, 80);
  return /^[A-Za-z0-9._-]+$/.test(limpo) ? limpo : null;
}

function tentarParseJson(texto: string): unknown {
  if (!texto || texto.trim().length === 0) return null;
  try {
    return JSON.parse(texto) as unknown;
  } catch {
    return null;
  }
}

/**
 * Executa uma chamada autenticada (`Authorization: Bearer` + `X-Macuxi-Conector-Id`) contra a API REST do Macuxi ERP,
 * sem vazar chave ou corpo bruto em erros (`RN-INT-28`). Suporta resposta comprimida (`Accept-Encoding: gzip, br`) e
 * envio comprimido (`Content-Encoding: gzip`) em lotes ou quando `comprimirCorpo: true` (T-0241).
 */
export async function chamarApiErp(
  porta: PortaHttpErp,
  entrada: {
    urlBase: string;
    caminho: string;
    query?: Readonly<Record<string, string | number | boolean | null | undefined>>;
    metodo: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    chaveApi: string;
    conectorId: string;
    idempotencyKey?: string;
    corpo?: unknown;
    comprimirCorpo?: boolean;
    chaveLimite?: string;
  },
): Promise<ResultadoChamadaApiErp> {
  const base = normalizarUrlBaseErp(entrada.urlBase);
  const caminhoLimpo = entrada.caminho.startsWith('/') ? entrada.caminho : `/${entrada.caminho}`;
  const params = new URLSearchParams();
  if (entrada.query) {
    for (const [k, v] of Object.entries(entrada.query)) {
      if (v === undefined || v === null) continue;
      params.set(k, String(v));
    }
  }
  const qs = params.toString();
  const url = `${base}${caminhoLimpo}${qs ? `?${qs}` : ''}`;

  const cabecalhos: Record<string, string> = {
    [CABECALHOS_API_REST_FDV.autorizacao]: `Bearer ${entrada.chaveApi}`,
    [CABECALHOS_API_REST_FDV.conectorId]: entrada.conectorId,
    accept: 'application/json',
    'accept-encoding': 'gzip, br',
  };
  let corpoEnvio: string | Uint8Array | undefined;
  if (entrada.corpo !== undefined) {
    cabecalhos['content-type'] = 'application/json; charset=utf-8';
    const jsonTexto = JSON.stringify(entrada.corpo);
    const comprimir = entrada.comprimirCorpo ?? caminhoLimpo.endsWith('/lotes');
    if (comprimir) {
      cabecalhos['content-encoding'] = 'gzip';
      corpoEnvio = gzipSync(Buffer.from(jsonTexto, 'utf8'));
    } else {
      corpoEnvio = jsonTexto;
    }
  }
  if (entrada.idempotencyKey) {
    cabecalhos[CABECALHOS_API_REST_FDV.idempotencia] = entrada.idempotencyKey;
  }

  try {
    const res = await porta({
      metodo: entrada.metodo,
      url,
      cabecalhos,
      ...(corpoEnvio !== undefined ? { corpo: corpoEnvio } : {}),
      chaveLimite: entrada.chaveLimite ?? entrada.conectorId,
    });
    const json = tentarParseJson(res.corpoTexto);
    const ok = res.status >= 200 && res.status < 300;
    return {
      ok,
      status: res.status,
      cabecalhos: res.cabecalhos,
      json,
      codigoErroErp: ok ? null : extrairCodigoSeguro(json),
      codigoErroRede: null,
    };
  } catch (e) {
    const codigoErroRede = e instanceof ErroHttpSaida ? e.codigo : 'REDE';
    return {
      ok: false,
      status: null,
      cabecalhos: {},
      json: null,
      codigoErroErp: null,
      codigoErroRede,
    };
  }
}
