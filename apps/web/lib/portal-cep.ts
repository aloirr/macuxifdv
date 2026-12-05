/**
 * Consulta de CEP para o portal Plataforma (T-0236, RN-CORE-75):
 * - Parsers puros para BrasilAPI (`street`, `neighborhood`, `city`, `state`) e ViaCEP (`logradouro`, `bairro`, `localidade`, `uf`).
 * - Consulta server-side com BrasilAPI primeiro e fallback ViaCEP (3 s cada), sem logar CEP nem endereço (LGPD).
 */
import { normalizarCep } from '@macuxi/comum/endereco';
import {
  CepEncontradoSchema,
  cepTemOitoDigitos,
  CODIGOS_CEP,
  ERRO_CEP_INVALIDO,
  type CepEncontrado,
} from '@macuxi/core/contracts';

export const TEMPO_CEP_PORTAL_MS = 3000;

export const MENSAGEM_CEP_NAO_ENCONTRADO = 'CEP não encontrado. Confira o número ou preencha à mão.';
export const MENSAGEM_CEP_INDISPONIVEL = 'Não foi possível pesquisar agora. Tente de novo ou preencha à mão.';

const texto = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const objeto = (v: unknown): Record<string, unknown> | null =>
  v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

function montarCep(
  logradouro: unknown,
  bairro: unknown,
  cidade: unknown,
  uf: unknown,
): CepEncontrado | null {
  const c = texto(cidade);
  const u = texto(uf).toUpperCase();
  if (c === '' || !/^[A-Z]{2}$/.test(u)) return null;
  return { logradouro: texto(logradouro), bairro: texto(bairro), cidade: c, uf: u };
}

/** Parser puro da BrasilAPI (`https://brasilapi.com.br/api/cep/v1/{cep}`). */
export function parseCepBrasilApi(corpo: unknown): CepEncontrado | null {
  const o = objeto(corpo);
  return o ? montarCep(o.street, o.neighborhood, o.city, o.state) : null;
}

/** Parser puro do ViaCEP (`https://viacep.com.br/ws/{cep}/json/`). */
export function parseCepViaCep(corpo: unknown): CepEncontrado | null {
  const o = objeto(corpo);
  if (!o || o.erro === true || o.erro === 'true') return null;
  return montarCep(o.logradouro, o.bairro, o.localidade, o.uf);
}

type ResultadoProvedor = { tipo: 'achou'; cep: CepEncontrado } | { tipo: 'nao_achou' } | { tipo: 'fora' };

async function consultarProvedor(
  fetcher: typeof fetch,
  url: string,
  parser: (corpo: unknown) => CepEncontrado | null,
): Promise<ResultadoProvedor> {
  try {
    const r = await fetcher(url, {
      headers: { accept: 'application/json' },
      cache: 'no-store',
      signal: AbortSignal.timeout(TEMPO_CEP_PORTAL_MS),
    });
    if (r.status === 404 || r.status === 400) return { tipo: 'nao_achou' };
    if (!r.ok) return { tipo: 'fora' };
    const cep = parser(await r.json());
    return cep ? { tipo: 'achou', cep } : { tipo: 'nao_achou' };
  } catch {
    return { tipo: 'fora' };
  }
}

export type ResultadoConsultaCepServidor =
  | { ok: true; dados: CepEncontrado }
  | { ok: false; status: 404 | 422 | 503; codigo: string; mensagem: string };

/**
 * Consulta CEP server-side para o Route Handler do portal:
 * 1) valida 8 dígitos (422);
 * 2) consulta BrasilAPI; se não achar ou cair, consulta ViaCEP;
 * 3) devolve 200 com `CepEncontrado`, 404 se inexistente, ou 503 se ambos estiverem fora.
 */
export async function consultarCepNoServidor(
  cepBruto: string,
  fetcher: typeof fetch = (...a) => fetch(...a),
): Promise<ResultadoConsultaCepServidor> {
  if (!cepTemOitoDigitos(cepBruto)) {
    return { ok: false, status: 422, codigo: CODIGOS_CEP.invalido, mensagem: ERRO_CEP_INVALIDO };
  }
  const cep = normalizarCep(cepBruto);
  const a = await consultarProvedor(fetcher, `https://brasilapi.com.br/api/cep/v1/${cep}`, parseCepBrasilApi);
  if (a.tipo === 'achou') return { ok: true, dados: CepEncontradoSchema.parse(a.cep) };

  const b = await consultarProvedor(fetcher, `https://viacep.com.br/ws/${cep}/json/`, parseCepViaCep);
  if (b.tipo === 'achou') return { ok: true, dados: CepEncontradoSchema.parse(b.cep) };

  if (a.tipo === 'fora' && b.tipo === 'fora') {
    return { ok: false, status: 503, codigo: CODIGOS_CEP.indisponivel, mensagem: MENSAGEM_CEP_INDISPONIVEL };
  }
  return { ok: false, status: 404, codigo: CODIGOS_CEP.naoEncontrado, mensagem: MENSAGEM_CEP_NAO_ENCONTRADO };
}
