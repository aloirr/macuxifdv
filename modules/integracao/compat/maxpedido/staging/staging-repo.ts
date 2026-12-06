/**
 * Repositório de staging isolado (`integracao.compat_staging`) para resolução de relações do WinThor/maxPedido
 * (Praças -> Regiões -> Tabelas de Preço, Embalagens/Caixa Master, IBGE/Cidades, Hierarquia, Pagamentos, Contatos).
 */
import { createHash } from 'node:crypto';
import type { ClienteBanco } from '@macuxi/platform-sdk';
import type { TIPOS_ORIGEM_COMPAT_STAGING } from '../../../db/nuvem';

export type TipoOrigemStaging = (typeof TIPOS_ORIGEM_COMPAT_STAGING)[number];

export interface RegistroStaging {
  readonly tipoOrigem: TipoOrigemStaging;
  readonly chaveOrigem: string;
  readonly chavePai?: string | null;
  readonly dados: Record<string, unknown>;
  readonly ativo?: boolean;
}

function hashStaging(dados: Record<string, unknown>): string {
  return createHash('sha256').update(JSON.stringify(dados)).digest('hex');
}

export async function gravarStagingBatch(
  db: ClienteBanco,
  tenantId: string,
  itens: readonly RegistroStaging[],
): Promise<void> {
  for (const item of itens) {
    const chave = item.chaveOrigem.trim();
    if (!chave) continue;
    const hash = hashStaging(item.dados);
    await db.query(
      `insert into integracao.compat_staging
         (tenant_id, tipo_origem, chave_origem, chave_pai, dados, hash_dados, ativo)
       values ($1, $2, $3, $4, $5::jsonb, $6, $7)
       on conflict (tenant_id, tipo_origem, chave_origem) where deleted_at is null do update set
         chave_pai = excluded.chave_pai,
         dados = excluded.dados,
         hash_dados = excluded.hash_dados,
         ativo = excluded.ativo`,
      [tenantId, item.tipoOrigem, chave, item.chavePai?.trim() || null, JSON.stringify(item.dados), hash, item.ativo ?? true],
    );
  }
}

export async function lerStagingPorChaves(
  db: ClienteBanco,
  tenantId: string,
  tipoOrigem: TipoOrigemStaging,
  chaves: readonly string[],
): Promise<Map<string, Record<string, unknown>>> {
  const unicas = [...new Set(chaves.map((c) => c.trim()).filter(Boolean))];
  if (unicas.length === 0) return new Map();
  const { rows } = await db.query<{ chave_origem: string; dados: Record<string, unknown> }>(
    `select chave_origem, dados
       from integracao.compat_staging
      where tenant_id = $1 and tipo_origem = $2 and chave_origem = any($3::text[]) and deleted_at is null and ativo`,
    [tenantId, tipoOrigem, unicas],
  );
  return new Map(rows.map((r) => [r.chave_origem, r.dados]));
}

export async function lerStagingPorPais(
  db: ClienteBanco,
  tenantId: string,
  tipoOrigem: TipoOrigemStaging,
  pais: readonly string[],
): Promise<Map<string, Record<string, unknown>[]>> {
  const unicos = [...new Set(pais.map((p) => p.trim()).filter(Boolean))];
  if (unicos.length === 0) return new Map();
  const { rows } = await db.query<{ chave_pai: string; dados: Record<string, unknown> }>(
    `select chave_pai, dados
       from integracao.compat_staging
      where tenant_id = $1 and tipo_origem = $2 and chave_pai = any($3::text[]) and deleted_at is null and ativo
      order by chave_origem asc`,
    [tenantId, tipoOrigem, unicos],
  );
  const mapa = new Map<string, Record<string, unknown>[]>();
  for (const r of rows) {
    const lista = mapa.get(r.chave_pai) ?? [];
    lista.push(r.dados);
    mapa.set(r.chave_pai, lista);
  }
  return mapa;
}
