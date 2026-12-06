/**
 * `integracao.nota.atualizado@1` -> `core.nota_erp` e `core.historico_compra` (histórico de compra do Cliente 360; T-0066;
 * RN-INT-02/04). Upsert por `external_id` (idempotente); nota inativada = `deleted_at`. Cliente ausente = `ReferenciaAusenteErp`
 * (a outbox repete, sem órfão). O `ano_mes` é calculado no fuso do tenant. Depois de gravar, recalcula o consolidado mensal do
 * mês novo e do mês/cliente antigos (a nota pode mudar de mês ou de cliente): valor = faturamento menos devolução das notas
 * vivas e não canceladas; pedidos/itens/última compra contam só faturamento. Log sem dado pessoal (só contagens).
 */
import { z } from 'zod';
import { ConsultaIndisponivel, definirConsulta, definirConsumidor, eventoTolerante, type ClienteBanco, type ConsumidorEvento, type ContextoConsumo } from '@macuxi/platform-sdk';
import { dataLocal, fotografiaDaHierarquia } from '../domain';
import { lerPessoas } from './hierarquia-superior';
import { clientePorExternalId, ReferenciaAusenteErp, usuarioPorExternalId } from './erp-apoio';
import { EVENTO_ERP_NOTA_ATUALIZADO } from '../../integracao/contracts';

/**
 * Espelho mínimo da consulta `vendedor.fotografia_do_pedido@1` (H3, RN-CORE-88; como `CONSULTA_PEDIDOS_DA_META`, o Core não importa o
 * pacote do Vendedor): o nome é a chave de ligação e o schema de saída tolera campos extras.
 */
export const CONSULTA_FOTOGRAFIA_DO_PEDIDO = definirConsulta({
  nome: 'vendedor.fotografia_do_pedido@1',
  entrada: z.object({ pedido_uuid: z.string().uuid() }),
  saida: z.object({ encontrado: z.boolean(), supervisor_id: z.string().uuid().nullable(), gerente_id: z.string().uuid().nullable() }),
});

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * RN-CORE-88 (H3): o trio da nota. Com pedido de origem, copia o supervisor e o gerente gravados nele; sem pedido, sem a consulta
 * (Vendedor inativo) ou com pedido sem fotografia, usa a hierarquia atual do vendedor da nota (§3.2 c). Sem vendedor = nulos.
 */
export async function fotografiaDaNota(ctx: Pick<ContextoConsumo, 'db' | 'consultar'>, pedidoUuid: string | null | undefined, usuarioId: string | null): Promise<{ supervisor_id: string | null; gerente_id: string | null }> {
  if (pedidoUuid && ID.test(pedidoUuid) && ctx.consultar) {
    try {
      const f = await ctx.consultar(CONSULTA_FOTOGRAFIA_DO_PEDIDO, { pedido_uuid: pedidoUuid });
      if (f?.encontrado && (f.supervisor_id || f.gerente_id)) return { supervisor_id: f.supervisor_id, gerente_id: f.gerente_id };
    } catch (e) {
      if (!(e instanceof ConsultaIndisponivel)) throw e;
    }
  }
  if (!usuarioId) return { supervisor_id: null, gerente_id: null };
  return fotografiaDaHierarquia(usuarioId, await lerPessoas(ctx.db));
}

export const EventoIntegracaoNotaAtualizado = eventoTolerante(EVENTO_ERP_NOTA_ATUALIZADO);

/** Recalcula o consolidado mensal do cliente a partir das notas vivas (sem notas = linha do ERP removida). */
export async function recalcularHistoricoCompra(db: ClienteBanco, clienteId: string, anoMes: string, fuso: string): Promise<void> {
  const r = await db.query<{ valor: string; pedidos: number; itens: number; ultima: string | null; total: number }>(
    `select coalesce(sum(case tipo when 'faturamento' then total_cents else -total_cents end), 0)::text as valor,
            count(*) filter (where tipo = 'faturamento')::int as pedidos,
            coalesce(sum(quantidade_itens) filter (where tipo = 'faturamento'), 0)::int as itens,
            to_char(max((emitida_em at time zone $3)::date) filter (where tipo = 'faturamento'), 'YYYY-MM-DD') as ultima,
            count(*)::int as total
       from core.nota_erp where cliente_id = $1 and ano_mes = $2 and not cancelada and deleted_at is null`,
    [clienteId, anoMes, fuso],
  );
  const l = r.rows[0]!;
  if (l.total === 0) {
    await db.query("update core.historico_compra set deleted_at = now() where cliente_id = $1 and ano_mes = $2 and origem = 'erp' and deleted_at is null", [clienteId, anoMes]);
    return;
  }
  const valor = Math.max(0, Number(l.valor));
  await db.query(
    `insert into core.historico_compra (tenant_id, cliente_id, ano_mes, valor_cents, pedidos, itens, ultima_compra_em, origem)
     values (plataforma.tenant_atual(), $1, $2, $3, $4, $5, $6::date, 'erp')
     on conflict (tenant_id, cliente_id, ano_mes) where deleted_at is null
     do update set valor_cents = excluded.valor_cents, pedidos = excluded.pedidos, itens = excluded.itens, ultima_compra_em = excluded.ultima_compra_em, origem = 'erp'`,
    [clienteId, anoMes, valor, l.pedidos, l.itens, l.ultima],
  );
}

export const consumidorNotaDoErp: ConsumidorEvento = definirConsumidor({
  evento: EventoIntegracaoNotaAtualizado,
  async executar(p, ctx: ContextoConsumo) {
    const r = p.registro;
    const fuso = ctx.fuso();
    const anterior = (await ctx.db.query<{ id: string; cliente_id: string; ano_mes: string }>('select id, cliente_id, ano_mes from core.nota_erp where external_id = $1 and deleted_at is null', [p.external_id])).rows[0];
    if (p.acao === 'inativado' || !r || r.ativo === false) {
      if (!anterior) return;
      const agora = ctx.agora();
      await ctx.db.query('update core.nota_fiscal_item set deleted_at = $2 where nota_id = $1 and deleted_at is null', [anterior.id, agora]);
      await ctx.db.query('update core.nota_erp set deleted_at = $2 where external_id = $1 and deleted_at is null', [p.external_id, agora]);
      await recalcularHistoricoCompra(ctx.db, anterior.cliente_id, anterior.ano_mes, fuso);
      return;
    }
    const clienteId = await clientePorExternalId(ctx.db, r.cliente_external_id);
    if (!clienteId) throw new ReferenciaAusenteErp('cliente');
    const anoMes = dataLocal(r.emitida_em, fuso).slice(0, 7);
    // RN-CORE-27 (T-0080): vendedor da nota. Ausente/desconhecido NÃO é erro: usuario_id fica nulo e o consumidor do vendedor completa depois.
    const vendedorExt = r.vendedor_external_id?.trim() || null;
    const usuarioId = vendedorExt ? await usuarioPorExternalId(ctx.db, vendedorExt) : null;
    // T-0186 (0090, aditivo): forma de pagamento (DESCRIÇÃO em texto livre, até 120 caracteres, como o ERP manda; sem relação com o cadastro de formas) e NF original (só devolução; série só com o número). Ausente = não altera.
    // T-0244 (0131, aditivo): linhas da NF-e (`itens[]`) ingeridas em `core.nota_fiscal_item` para Cliente 360 › Notas fiscais e itens.
    type ItemNotaErp = {
      sequencia: number;
      produto_external_id?: string | null;
      produto_codigo: string;
      produto_nome: string;
      unidade?: string | null;
      fator?: number | null;
      quantidade: number;
      preco_unitario_cents: number;
      total_cents: number;
      external_id?: string | null;
    };
    const novos = r as typeof r & { forma_pagamento?: string | null; nf_origem_numero?: string | null; nf_origem_serie?: string | null; itens?: ItemNotaErp[] | null };
    const forma = novos.forma_pagamento?.trim().slice(0, 120) || null;
    const origemNumero = r.tipo === 'devolucao' ? novos.nf_origem_numero?.trim() || null : null;
    const origemSerie = origemNumero ? novos.nf_origem_serie?.trim() || null : null;
    const itensNota: ItemNotaErp[] | null = Array.isArray(novos.itens) ? novos.itens : null;
    const qtdItens = r.quantidade_itens ?? (itensNota ? itensNota.length : 0);
    const foto = await fotografiaDaNota(ctx, r.pedido_uuid, usuarioId);
    const gravada = await ctx.db.query<{ id: string }>(
      `insert into core.nota_erp (tenant_id, external_id, cliente_id, tipo, numero, serie, emitida_em, ano_mes, total_cents, quantidade_itens, pedido_uuid, cancelada, vendedor_external_id, usuario_id, forma_pagamento, nf_origem_numero, nf_origem_serie, supervisor_id, gerente_id)
       values (plataforma.tenant_atual(), $1, $2, $3, $4, $5, $6::timestamptz, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)
       on conflict (tenant_id, external_id) where deleted_at is null
       do update set cliente_id = excluded.cliente_id, tipo = excluded.tipo, numero = excluded.numero, serie = excluded.serie, emitida_em = excluded.emitida_em,
                     ano_mes = excluded.ano_mes, total_cents = excluded.total_cents, quantidade_itens = excluded.quantidade_itens,
                     pedido_uuid = excluded.pedido_uuid, cancelada = excluded.cancelada,
                     vendedor_external_id = excluded.vendedor_external_id, usuario_id = excluded.usuario_id,
                     supervisor_id = coalesce(core.nota_erp.supervisor_id, excluded.supervisor_id), gerente_id = coalesce(core.nota_erp.gerente_id, excluded.gerente_id),
                     forma_pagamento = coalesce(excluded.forma_pagamento, core.nota_erp.forma_pagamento),
                     nf_origem_numero = case when excluded.tipo = 'devolucao' then coalesce(excluded.nf_origem_numero, core.nota_erp.nf_origem_numero) end,
                     nf_origem_serie = case when excluded.tipo <> 'devolucao' then null when excluded.nf_origem_numero is null then core.nota_erp.nf_origem_serie else excluded.nf_origem_serie end
       returning id`,
      [r.external_id, clienteId, r.tipo, r.numero.trim(), r.serie?.trim() || null, r.emitida_em, anoMes, r.total_cents, qtdItens, r.pedido_uuid ?? null, r.cancelada ?? false, vendedorExt, usuarioId, forma, origemNumero, origemSerie, foto.supervisor_id, foto.gerente_id],
    );
    const notaId = gravada.rows[0]?.id;
    if (notaId && itensNota !== null) {
      const extIds = [...new Set(itensNota.map((i: ItemNotaErp) => i.produto_external_id?.trim()).filter((x: string | undefined): x is string => Boolean(x)))];
      const mapaProdutos = new Map<string, string>();
      if (extIds.length > 0) {
        const prods = await ctx.db.query<{ id: string; external_id: string }>('select id, external_id from core.produto where external_id = any($1::text[]) and deleted_at is null', [extIds]);
        for (const pr of prods.rows) mapaProdutos.set(pr.external_id, pr.id);
      }
      const sequencias: number[] = [];
      for (const it of itensNota) {
        sequencias.push(it.sequencia);
        const prodExt = it.produto_external_id?.trim() || null;
        const prodId = prodExt ? (mapaProdutos.get(prodExt) ?? null) : null;
        const itemExt = it.external_id?.trim() || `${r.external_id}#${it.sequencia}`;
        await ctx.db.query(
          `insert into core.nota_fiscal_item (tenant_id, nota_id, cliente_id, sequencia, produto_id, produto_codigo, produto_nome, unidade, fator, quantidade, preco_unitario_cents, total_cents, external_id)
           values (plataforma.tenant_atual(), $1::uuid, $2::uuid, $3::int, $4::uuid, $5, $6, $7, $8, $9, $10::bigint, $11::bigint, $12)
           on conflict (tenant_id, nota_id, sequencia) where deleted_at is null
           do update set cliente_id = excluded.cliente_id, produto_id = excluded.produto_id,
                         produto_codigo = excluded.produto_codigo, produto_nome = excluded.produto_nome, unidade = excluded.unidade,
                         fator = excluded.fator, quantidade = excluded.quantidade, preco_unitario_cents = excluded.preco_unitario_cents,
                         total_cents = excluded.total_cents, external_id = excluded.external_id`,
          [notaId, clienteId, it.sequencia, prodId, it.produto_codigo.trim(), it.produto_nome.trim(), it.unidade?.trim() || null, it.fator ?? null, it.quantidade, it.preco_unitario_cents, it.total_cents, itemExt],
        );
      }
      if (sequencias.length === 0) {
        await ctx.db.query('update core.nota_fiscal_item set deleted_at = $2 where nota_id = $1::uuid and deleted_at is null', [notaId, ctx.agora()]);
      } else {
        await ctx.db.query('update core.nota_fiscal_item set deleted_at = $3 where nota_id = $1::uuid and deleted_at is null and not (sequencia = any($2::int[]))', [notaId, sequencias, ctx.agora()]);
      }
    }
    await recalcularHistoricoCompra(ctx.db, clienteId, anoMes, fuso);
    if (anterior && (anterior.cliente_id !== clienteId || anterior.ano_mes !== anoMes)) await recalcularHistoricoCompra(ctx.db, anterior.cliente_id, anterior.ano_mes, fuso);
  },
});
