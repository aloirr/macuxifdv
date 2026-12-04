/**
 * Regra pura de `Idempotency-Key` com retenção de 24 h para rotas REST unitárias da API do FDV
 * (`integracao.idempotencia_api`, ADR 0089 §2.2, RN-INT-25).
 *
 * Sem I/O: valida o formato da chave, calcula a expiração (24 h) e decide entre executar, repetir resposta gravada
 * (`Idempotency-Replayed: true`), descartar registro expirado ou recusar conflito (`409 CONFLITO`).
 */
import { METODOS_IDEMPOTENCIA_API, REGEX_CHAVE_IDEMPOTENCIA, type MetodoIdempotenciaApi } from '../contracts';
import { jsonCanonico } from './idempotencia';

export { METODOS_IDEMPOTENCIA_API, type MetodoIdempotenciaApi };

export const RETENCAO_IDEMPOTENCIA_API_HORAS = 24;

export type ResultadoChaveIdempotenciaApi =
  | { readonly ok: true; readonly chave: string }
  | { readonly ok: false; readonly status: 400; readonly codigo: 'CHAVE_IDEMPOTENCIA_INVALIDA'; readonly mensagem: string };

/** Valida `Idempotency-Key` conforme o CHECK da migração 0123 e a RN-INT-25 (`REGEX_CHAVE_IDEMPOTENCIA`). */
export function validarChaveIdempotenciaApi(chave: unknown): ResultadoChaveIdempotenciaApi {
  if (typeof chave === 'string' && REGEX_CHAVE_IDEMPOTENCIA.test(chave)) {
    return { ok: true, chave };
  }
  return {
    ok: false,
    status: 400,
    codigo: 'CHAVE_IDEMPOTENCIA_INVALIDA',
    mensagem:
      'O cabeçalho Idempotency-Key é obrigatório nesta operação e deve ter de 16 a 128 caracteres (letras, números, ponto, hífen, sublinhado e dois-pontos).',
  };
}

/** Representação canônica estável do corpo da requisição para cálculo do SHA-256 (independente da ordem das chaves e preservando propriedades `null` para diferenciar `{ campo: null }` de `{}` em `PATCH`). */
export function conteudoCanonicoIdempotenciaApi(corpo: unknown): string {
  return jsonCanonico(corpo === undefined ? null : corpo, { preservarNulos: true });
}

/** Calcula o instante `expira_em` (ISO-8601 UTC) somando a janela de retenção (padrão 24 h, RN-INT-25). */
export function calcularExpiracaoIdempotenciaApi(agoraIso: string, horas = RETENCAO_IDEMPOTENCIA_API_HORAS): string {
  const baseMs = Date.parse(agoraIso);
  if (!Number.isFinite(baseMs) || !Number.isFinite(horas) || horas <= 0) {
    throw new RangeError('calcularExpiracaoIdempotenciaApi: agoraIso e horas devem ser válidos');
  }
  return new Date(baseMs + horas * 3_600_000).toISOString();
}

export interface RegistroIdempotenciaApi {
  readonly metodo: MetodoIdempotenciaApi;
  readonly caminho: string;
  readonly hash_corpo: string;
  readonly status_http: number;
  readonly resposta_json: unknown;
  readonly expira_em: string;
}

export type DecisaoIdempotenciaApi =
  | { readonly acao: 'executar' }
  | { readonly acao: 'expirada' }
  | { readonly acao: 'repetir'; readonly status_http: number; readonly resposta_json: unknown }
  | {
      readonly acao: 'conflito';
      readonly status: 409;
      readonly codigo: 'CONFLITO';
      readonly mensagem: string;
    };

/**
 * Decide o tratamento de uma `Idempotency-Key` na tabela `integracao.idempotencia_api` (`RN-INT-25`):
 * - Sem registro → `executar`;
 * - Registro com `expira_em <= agora` → `expirada` (pode gravar resposta nova);
 * - Mesmo método, caminho e hash do corpo dentro das 24 h → `repetir` (devolve mesma resposta + `Idempotency-Replayed: true`);
 * - Mesmo `Idempotency-Key` com método, caminho ou corpo divergentes dentro das 24 h → `409 CONFLITO`.
 */
export function decidirIdempotenciaApi(entrada: {
  existente: RegistroIdempotenciaApi | null;
  metodo: MetodoIdempotenciaApi;
  caminho: string;
  hashCorpo: string;
  agoraIso: string;
}): DecisaoIdempotenciaApi {
  const { existente } = entrada;
  if (existente === null) return { acao: 'executar' };

  const agoraMs = Date.parse(entrada.agoraIso);
  const expiraMs = Date.parse(existente.expira_em);
  if (Number.isFinite(agoraMs) && Number.isFinite(expiraMs) && expiraMs <= agoraMs) {
    return { acao: 'expirada' };
  }

  if (
    existente.metodo === entrada.metodo
    && existente.caminho === entrada.caminho
    && existente.hash_corpo === entrada.hashCorpo
  ) {
    return {
      acao: 'repetir',
      status_http: existente.status_http,
      resposta_json: existente.resposta_json,
    };
  }

  return {
    acao: 'conflito',
    status: 409,
    codigo: 'CONFLITO',
    mensagem:
      'A Idempotency-Key informada já foi utilizada nas últimas 24 horas com método, caminho ou corpo diferente. Gere uma nova Idempotency-Key.',
  };
}
