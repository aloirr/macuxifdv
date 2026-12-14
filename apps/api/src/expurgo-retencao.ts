/**
 * Expurgo diário da outbox (`plataforma.expurgar_outbox`, 0011) e da retenção da integração (`integracao.expurgar_retencao`, 0010/0124),
 * executado no worker pelo papel `macuxi_worker`.
 *
 * - Remove eventos já publicados há mais dias que a retenção configurada por tenant (padrão 30 dias; pendentes nunca saem).
 * - Remove lotes/credenciais > 12 meses, anula `lote_staging.corpo` > 7d/30d, limpa `idempotencia_api` vencida (> 24h)
 *   e anula `webhook_recebido.payload` concluído/falhou > 30d mantendo a linha para deduplicação.
 * - Sem a função no banco, o worker não liga o respectivo laço. Log: apenas contagens e nomes de item (zero PII).
 */

export const LOTE_EXPURGO_OUTBOX = 10_000;
export const LOTE_EXPURGO_INTEGRACAO = 5_000;
export const MAX_LOTES_EXPURGO_RETENCAO = 100;
/** Uma vez por dia; o 1º ciclo roda na subida do worker (ou `MACUXI_EXPURGO_RETENCAO_MS`; `0` desliga). */
export const INTERVALO_EXPURGO_RETENCAO_MS = 24 * 60 * 60_000;

export const SQL_EXPURGO_OUTBOX = 'select item, quantidade from plataforma.expurgar_outbox($1::timestamptz, $2::int)';
export const SQL_EXISTE_EXPURGO_OUTBOX =
  "select to_regprocedure('plataforma.expurgar_outbox(timestamptz, integer)') is not null as ok";

export const SQL_EXPURGO_INTEGRACAO = 'select item, quantidade from integracao.expurgar_retencao($1::timestamptz, $2::int)';
export const SQL_EXISTE_EXPURGO_INTEGRACAO =
  "select to_regprocedure('integracao.expurgar_retencao(timestamptz, integer)') is not null as ok";

export interface ResumoExpurgoOutbox {
  lotes: number;
  evento: number;
  evento_consumo: number;
}

export interface ResumoExpurgoIntegracao {
  lotes: number;
  total: number;
  totais: Record<string, number>;
}

type ConsultaItemQuantidade = {
  query(sql: string, params: unknown[]): Promise<{ rows: { item: string; quantidade: number | string }[] }>;
};

export async function expurgarOutbox(
  pool: ConsultaItemQuantidade,
  agora: Date,
  maxLotes = MAX_LOTES_EXPURGO_RETENCAO,
): Promise<ResumoExpurgoOutbox> {
  let lotes = 0;
  let evento = 0;
  let eventoConsumo = 0;
  for (;;) {
    const { rows } = await pool.query(SQL_EXPURGO_OUTBOX, [agora.toISOString(), LOTE_EXPURGO_OUTBOX]);
    lotes += 1;
    let evLote = 0;
    let consLote = 0;
    for (const r of rows) {
      const q = Number(r.quantidade);
      if (!Number.isFinite(q) || q <= 0) continue;
      if (r.item === 'evento') evLote += q;
      else if (r.item === 'evento_consumo') consLote += q;
    }
    evento += evLote;
    eventoConsumo += consLote;
    if ((evLote < LOTE_EXPURGO_OUTBOX && consLote < LOTE_EXPURGO_OUTBOX) || lotes >= maxLotes) break;
  }
  return { lotes, evento, evento_consumo: eventoConsumo };
}

export async function expurgarRetencaoIntegracao(
  pool: ConsultaItemQuantidade,
  agora: Date,
  maxLotes = MAX_LOTES_EXPURGO_RETENCAO,
): Promise<ResumoExpurgoIntegracao> {
  let lotes = 0;
  let total = 0;
  const totais: Record<string, number> = {};
  for (;;) {
    const { rows } = await pool.query(SQL_EXPURGO_INTEGRACAO, [agora.toISOString(), LOTE_EXPURGO_INTEGRACAO]);
    lotes += 1;
    let algumLoteCheio = false;
    for (const r of rows) {
      const q = Number(r.quantidade);
      if (!Number.isFinite(q) || q <= 0) continue;
      totais[r.item] = (totais[r.item] ?? 0) + q;
      total += q;
      if (q >= LOTE_EXPURGO_INTEGRACAO) algumLoteCheio = true;
    }
    if (!algumLoteCheio || lotes >= maxLotes) break;
  }
  return { lotes, total, totais };
}
