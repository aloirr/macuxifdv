/**
 * Helper transacional de `Idempotency-Key` com retenção de 24 h em `integracao.idempotencia_api`
 * (ADR 0089 §2.2, RN-INT-25).
 *
 * Projetado para os endpoints unitários REST (`POST`, `PUT`, `PATCH`, `DELETE`):
 * - Valida o formato da `Idempotency-Key` (`400 CHAVE_IDEMPOTENCIA_INVALIDA`);
 * - Reproduz exatamente a resposta gravada com `Idempotency-Replayed: true` para repetições idênticas dentro das 24 h;
 * - Recusa com `409 CONFLITO` quando a mesma chave é reutilizada nas 24 h com método, caminho ou corpo divergente;
 * - Renova automaticamente registros expirados (`expira_em <= agora`) e trata corrida simultânea na UNIQUE parcial.
 */
import { createHash } from 'node:crypto';
import { CABECALHOS_API_REST_FDV, ErroConector, type ClienteBanco } from '@macuxi/platform-sdk';
import {
  calcularExpiracaoIdempotenciaApi,
  conteudoCanonicoIdempotenciaApi,
  decidirIdempotenciaApi,
  RETENCAO_IDEMPOTENCIA_API_HORAS,
  validarChaveIdempotenciaApi,
  type MetodoIdempotenciaApi,
  type RegistroIdempotenciaApi,
} from '../domain';
import { iso } from './bko-comum';

interface LinhaIdempotenciaApi {
  metodo: MetodoIdempotenciaApi;
  caminho: string;
  hash_corpo: string;
  status_http: number;
  resposta_json: unknown;
  expira_em: Date | string;
}

/** Calcula o SHA-256 hexadecimal canônico (64 chars minúsculos) do corpo da requisição. */
export function hashCorpoIdempotenciaApi(corpo: unknown): string {
  return createHash('sha256').update(conteudoCanonicoIdempotenciaApi(corpo), 'utf8').digest('hex');
}

export interface EntradaExecucaoIdempotenciaApi<T> {
  readonly tenantId: string;
  readonly conectorId: string;
  readonly chave: unknown;
  readonly metodo: MetodoIdempotenciaApi;
  readonly caminho: string;
  readonly corpo: unknown;
  readonly agora: Date;
  readonly retencaoHoras?: number;
  readonly executar: () => Promise<{ status: number; resposta: T }>;
}

export interface ResultadoExecucaoIdempotenciaApi<T> {
  readonly repetido: boolean;
  readonly status: number;
  readonly resposta: T;
  readonly cabecalhos: Readonly<Record<string, string>>;
}

async function lerRegistro(
  db: ClienteBanco,
  tenantId: string,
  conectorId: string,
  chave: string,
): Promise<RegistroIdempotenciaApi | null> {
  const { rows } = await db.query<LinhaIdempotenciaApi>(
    `select metodo, caminho, hash_corpo, status_http, resposta_json, expira_em
       from integracao.idempotencia_api
      where tenant_id = $1 and conector_id = $2 and chave = $3 and deleted_at is null
      limit 1`,
    [tenantId, conectorId, chave],
  );
  const r = rows[0];
  if (!r) return null;
  return {
    metodo: r.metodo,
    caminho: r.caminho,
    hash_corpo: r.hash_corpo,
    status_http: Number(r.status_http),
    resposta_json: r.resposta_json,
    expira_em: iso(r.expira_em) as string,
  };
}

/**
 * Executa uma operação REST unitária sob guarda de `Idempotency-Key` 24 h em `integracao.idempotencia_api` (`RN-INT-25`).
 * Deve ser chamado dentro de `ctx.comTenant` para participar da mesma transação e do RLS do tenant.
 */
export async function executarComIdempotenciaApi<T>(
  db: ClienteBanco,
  entrada: EntradaExecucaoIdempotenciaApi<T>,
): Promise<ResultadoExecucaoIdempotenciaApi<T>> {
  const validada = validarChaveIdempotenciaApi(entrada.chave);
  if (!validada.ok) {
    throw new ErroConector(validada.status, {
      codigo: validada.codigo,
      mensagem: validada.mensagem,
      erros: [{ codigo: validada.codigo, campo: 'Idempotency-Key', mensagem: validada.mensagem }],
    });
  }

  const chave = validada.chave;
  const caminho = entrada.caminho.slice(0, 300);
  const hashCorpo = hashCorpoIdempotenciaApi(entrada.corpo);
  const agoraIso = entrada.agora.toISOString();
  const expiraEm = calcularExpiracaoIdempotenciaApi(agoraIso, entrada.retencaoHoras ?? RETENCAO_IDEMPOTENCIA_API_HORAS);

  const avaliarExistente = (existente: RegistroIdempotenciaApi | null): ResultadoExecucaoIdempotenciaApi<T> | 'expirada' | null => {
    const decisao = decidirIdempotenciaApi({
      existente,
      metodo: entrada.metodo,
      caminho,
      hashCorpo,
      agoraIso,
    });
    if (decisao.acao === 'conflito') {
      throw new ErroConector(decisao.status, {
        codigo: decisao.codigo,
        mensagem: decisao.mensagem,
        erros: [{ codigo: decisao.codigo, campo: 'Idempotency-Key', mensagem: decisao.mensagem }],
      });
    }
    if (decisao.acao === 'repetir') {
      return {
        repetido: true,
        status: decisao.status_http,
        resposta: decisao.resposta_json as T,
        cabecalhos: { [CABECALHOS_API_REST_FDV.idempotenciaReplayed]: 'true' },
      };
    }
    return decisao.acao === 'expirada' ? 'expirada' : null;
  };

  // Serializa requisições simultâneas com a mesma (tenant_id, conector_id, chave) na transação atual
  // antes da leitura e do efeito colateral (evita execução dupla em corrida concorrente, RN-INT-25).
  await db.query(
    `select pg_advisory_xact_lock(hashtextextended('integracao.idempotencia_api:' || $1::text || ':' || $2::text || ':' || $3::text, 0))`,
    [entrada.tenantId, entrada.conectorId, chave],
  );

  const primeira = avaliarExistente(await lerRegistro(db, entrada.tenantId, entrada.conectorId, chave));
  if (primeira && primeira !== 'expirada') return primeira;

  if (primeira === 'expirada') {
    await db.query(
      `update integracao.idempotencia_api
          set deleted_at = $4::timestamptz
        where tenant_id = $1 and conector_id = $2 and chave = $3 and deleted_at is null`,
      [entrada.tenantId, entrada.conectorId, chave, agoraIso],
    );
  }

  const resultado = await entrada.executar();
  const respostaJson = resultado.resposta === undefined ? null : JSON.stringify(resultado.resposta);

  const { rows: inserido } = await db.query<{ id: string }>(
    `insert into integracao.idempotencia_api
       (tenant_id, conector_id, chave, metodo, caminho, hash_corpo, status_http, resposta_json, expira_em)
     values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::timestamptz)
     on conflict (tenant_id, conector_id, chave) where deleted_at is null do nothing
     returning id`,
    [entrada.tenantId, entrada.conectorId, chave, entrada.metodo, caminho, hashCorpo, resultado.status, respostaJson, expiraEm],
  );

  if (!inserido[0]?.id) {
    // Corrida simultânea na UNIQUE parcial: relê o registro vencedor para responder replay ou 409 CONFLITO
    const segunda = avaliarExistente(await lerRegistro(db, entrada.tenantId, entrada.conectorId, chave));
    if (segunda && segunda !== 'expirada') return segunda;
    throw new Error('idempotencia_api: registro não gravado e ausente na releitura');
  }

  return {
    repetido: false,
    status: resultado.status,
    resposta: resultado.resposta,
    cabecalhos: {},
  };
}
