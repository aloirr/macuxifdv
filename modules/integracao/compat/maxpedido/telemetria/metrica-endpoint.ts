/**
 * Telemetria sem PII dos 111 endpoints do Modo 3 (`integracao.compat_endpoint_metrica` — ADR 0092 §5.5, RN-INT-39).
 * Alimenta o Monitor de Compatibilidade na tela `Empresa › Integração`.
 */
import type { ClienteBanco } from '@macuxi/platform-sdk';
import type { CompatEndpointMetricaResumo } from '../../../contracts';
import type { DirecaoCompat, ModoTratamentoCompat } from '../contratos/endpoints-catalogo';

export async function registrarMetricaEndpointCompat(
  db: ClienteBanco,
  entrada: {
    tenantId: string;
    endpoint: string;
    modoTratamento: ModoTratamentoCompat;
    direcao: DirecaoCompat;
    registros: number;
    statusHttp: number;
    agoraIso: string;
  },
): Promise<void> {
  const registros = Math.max(0, Math.trunc(entrada.registros));
  const statusHttp = Math.min(599, Math.max(100, Math.trunc(entrada.statusHttp)));
  await db.query(
    `insert into integracao.compat_endpoint_metrica
       (tenant_id, endpoint, modo_tratamento, direcao, ultima_chamada_em, total_chamadas, total_registros, ultimo_lote_registros, ultimo_status_http)
     values ($1, $2, $3, $4, $5::timestamptz, 1, $6::bigint, $6::integer, $7::integer)
     on conflict (tenant_id, lower(endpoint)) where deleted_at is null do update set
       endpoint = excluded.endpoint,
       modo_tratamento = excluded.modo_tratamento,
       direcao = excluded.direcao,
       ultima_chamada_em = excluded.ultima_chamada_em,
       total_chamadas = integracao.compat_endpoint_metrica.total_chamadas + 1,
       total_registros = integracao.compat_endpoint_metrica.total_registros + excluded.total_registros,
       ultimo_lote_registros = excluded.ultimo_lote_registros,
       ultimo_status_http = excluded.ultimo_status_http`,
    [
      entrada.tenantId,
      entrada.endpoint.slice(0, 80),
      entrada.modoTratamento,
      entrada.direcao,
      entrada.agoraIso,
      registros,
      statusHttp,
    ],
  );
}

interface LinhaMetrica {
  endpoint: string;
  modo_tratamento: 'ativo' | 'passivo';
  direcao: 'entrada' | 'saida_retorno';
  ultima_chamada_em: Date | string;
  total_chamadas: string | number;
  total_registros: string | number;
  ultimo_lote_registros: number;
  ultimo_status_http: number;
}

export async function listarMetricasCompat(
  db: ClienteBanco,
  tenantId: string,
): Promise<CompatEndpointMetricaResumo[]> {
  const { rows } = await db.query<LinhaMetrica>(
    `select endpoint, modo_tratamento, direcao, ultima_chamada_em, total_chamadas, total_registros, ultimo_lote_registros, ultimo_status_http
       from integracao.compat_endpoint_metrica
      where tenant_id = $1 and deleted_at is null
      order by ultima_chamada_em desc, endpoint asc`,
    [tenantId],
  );
  return rows.map((r) => ({
    endpoint: r.endpoint,
    modo_tratamento: r.modo_tratamento,
    direcao: r.direcao,
    ultima_chamada_em: r.ultima_chamada_em instanceof Date ? r.ultima_chamada_em.toISOString() : new Date(r.ultima_chamada_em).toISOString(),
    total_chamadas: Number(r.total_chamadas),
    total_registros: Number(r.total_registros),
    ultimo_lote_registros: Number(r.ultimo_lote_registros),
    ultimo_status_http: Number(r.ultimo_status_http),
  }));
}
