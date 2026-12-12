/**
 * Rotas de pedido do Vendedor (`/v1/vendedor`; T-0029 §5 e §6, ADR 0011): lista com filtros e cursor, detalhe, aprovar,
 * rejeitar, cancelar e alçadas. A API é declarativa; o `createApp` aplica login, licença, perfil (RN-PRO-01) e Zod.
 * Escopo de leitura e decisão = usuários visíveis (RN-CORE-04, mesma função do pull): fora dele, 404 sem revelar existência.
 */
import { z } from 'zod';
import { CONSULTA_CADASTRO_RESUMO } from '@macuxi/core/contracts';
import { CONSULTA_CANCELAMENTO_ERP } from '@macuxi/integracao/contracts';
import {
  ehConsultaIndisponivel,
  ErroHttpModulo,
  ErroNaoEncontrado,
  promotorNaRequisicao,
  ErroRegraNegocio,
  type ClienteBanco,
  type ContextoBase,
  type RotaModulo,
  type TransacaoTenant,
} from '@macuxi/platform-sdk';
import {
  CORPO_DA_DECISAO,
  EVENTO_PEDIDO_APROVACAO_DECIDIDA,
  EVENTO_PEDIDO_APROVADO,
  EVENTO_PEDIDO_CANCELADO,
  EVENTO_PEDIDO_STATUS_ALTERADO,
  OrderListQuery,
  ROTA_DA_DECISAO,
  SimularImpostosVendedorEntradaSchema,
  SimularImpostosVendedorSaidaSchema,
  type AprovarPedidoRequest,
  type DecisaoAprovacaoResposta,
  type RejeitarPedidoRequest,
  type DiscountPolicy as AlcadaApi,
  type Order,
  type OrderDetail,
} from '../contracts';
import { decidirAprovacao, type DecisaoAprovador, maiorNivel, niveisDosParametros, politicaDosParametros, simularImpostosPedidoLocal, situacaoDoOrcamento, enviadoAoErp, statusDoContrato, verificarCancelamento, type NivelAprovacao } from '../domain';
import { ORDER_STATUSES, type OrderStatus } from '../domain/order';
import { payloadAprovado } from './aprovado-erp';
import { aprovacoesComNomes, comNomesDosDecisores, gravarAprovacoes, gravarDecisoes, lerAprovacoes, nomesDosDecisores } from './aprovacoes';
import { paraDetalhe, paraOrder, qtd, type LinhaEvento, type LinhaItem, type LinhaNotaDevolucao, type LinhaNotaFaturamento, type LinhaPedido } from './mapeamento';
import { preVenda, type DocumentoPreVenda } from './pre-venda';
import { DEVOLUCAO_LIGADA, FATURAMENTO_LIGADO } from './retorno-erp';
import { exigirLeituraDePedidos } from './opcao-promotor';
import { COLUNA_DEVOLVIDO, escopoDoPedido, JUNCAO_FATURAMENTO } from './sync';

/** T-0053: campos da pré-venda no pedido/orçamento (vazio para pedido sem pré-venda ou sem a 0013). */
function camposPreVenda(doc: DocumentoPreVenda | undefined, status: string): Partial<Order> {
  if (!doc) return {};
  return {
    tipo: doc.tipo,
    validade_ate: doc.validade_ate,
    validade_data: doc.validade_data,
    situacao_orcamento: doc.tipo === 'orcamento' ? situacaoDoOrcamento({ status, validade_ate: doc.validade_ate, convertido_pedido_id: doc.convertido_pedido_id }) : null,
    orcamento_origem_id: doc.orcamento_origem_id,
    convertido_pedido_id: doc.convertido_pedido_id,
  };
}

const UTC = `'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'`;
const ts = (c: string, pre = 'p.') => `to_char(${pre}${c} at time zone 'UTC', ${UTC}) as ${c}`;

/**
 * RN-VEN-18: situação do orçamento no SQL, igual a `situacaoDoOrcamento` (cancelado e convertido prevalecem; o resto é aberto: o
 * orçamento não vence, RN-VEN-18). $10 = fuso, sem parâmetro de relógio. Só faz sentido com `tipo = 'orcamento'`.
 */
const SQL_SITUACAO_ORCAMENTO = `(case when p.status = 'cancelled' then 'cancelado'
    when exists (select 1 from vendedor.pedido c where c.tenant_id = p.tenant_id and c.orcamento_id = p.id and c.deleted_at is null) then 'convertido'
    else 'aberto' end)`;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ParamsPedido = z.object({ id: z.string().uuid() });
const CorpoCancelar = z.object({ motivo: z.string().max(500).optional() }).default({});
const NAO_ENCONTRADO = ['PEDIDO_NAO_ENCONTRADO', 'Pedido não encontrado.'] as const;

/** T-0054: resumo do faturamento (0013; só com `FATURAMENTO_LIGADO`): total faturado, notas e última NF. */
const COLUNAS_FATURAMENTO = `${COLUNA_DEVOLVIDO}, p.total_faturado_cents::float8 as faturado_cents, fat.notas as notas_faturamento, fat.ultima as ultima_nota_numero`;
const COLUNAS_BASE = `p.id, p.numero, p.vendedor_id, p.autor_id, p.vendedor_nome, p.cliente_id, p.cliente_nome, p.cliente_resumo, p.tabela_preco_id,
  p.condicao_pagamento, p.condicao_pagamento_descricao, p.status, p.desconto_pct::float8 as desconto_pct,
  p.total_tabela_cents::float8 as total_tabela_cents, p.total_cents::float8 as total_cents, p.nivel_aprovacao, p.motivos_aprovacao,
  p.motivo_rejeicao, p.observacao, p.numero_erp, ${ts('criado_no_aparelho_em')}, ${ts('recebido_em')}, ${ts('created_at')}, ${ts('updated_at')},
  coalesce(x.itens, 0) as itens, coalesce(x.unidades, 0) as unidades,
  p.acrescimo_pct::float8 as acrescimo_pct, p.desconto_efetivo_pct::float8 as desconto_efetivo_pct, p.frete_modalidade, p.transportadora_nome,
  p.transportadora_documento, p.transportadora_telefone, p.transportadora_digitada, p.endereco_entrega,
  p.desconto_valor_cents::float8 as desconto_valor_cents, p.acrescimo_valor_cents::float8 as acrescimo_valor_cents, p.ajuste_em,
  p.forma_pagamento_id, p.forma_pagamento_nome, p.prazo_pagamento_id, p.prazo_descricao, p.prazo_parcelas_dias, p.prazo_medio_dias,
  round(p.prazo_percentual_ajuste, 2)::float8 as prazo_percentual_ajuste,
  p.filial_id, p.filial, p.posicao_operacional, p.criticas_erp, p.itens_cortados_erp,
  p.v_icms_st_cents::float8 as v_icms_st_cents, p.v_ipi_cents::float8 as v_ipi_cents,
  p.v_desconto_suframa_cents::float8 as v_desconto_suframa_cents, p.impostos_origem`;
const COLUNAS = `${COLUNAS_BASE}${FATURAMENTO_LIGADO ? COLUNAS_FATURAMENTO : ''}`;
const JUNCAO_ITENS = `left join lateral (select count(*)::int as itens, coalesce(sum(i.quantidade), 0) as unidades
    from vendedor.pedido_item i where i.tenant_id = p.tenant_id and i.pedido_id = p.id and i.deleted_at is null) x on true`;

function codificarCursor(createdAt: string, id: string): string {
  return Buffer.from(`${createdAt}|${id}`, 'utf8').toString('base64url');
}
function decodificarCursor(c: string): { createdAt: string; id: string } | null {
  try {
    const [createdAt, id] = Buffer.from(c, 'base64url').toString('utf8').split('|');
    return createdAt && id && /^[0-9a-f-]{36}$/i.test(id) && !Number.isNaN(Date.parse(createdAt)) ? { createdAt, id } : null;
  } catch {
    return null;
  }
}
const escaparLike = (q: string) => q.replace(/[\\%_]/g, (m) => `\\${m}`);

/** Carrega o pedido (se estiver no escopo de leitura do usuário) com itens e histórico. `null` = inexistente ou fora do escopo. */
async function carregarDetalhe(ctx: ContextoBase, db: ClienteBanco, tx: TransacaoTenant, id: string, bloquear = false): Promise<{ linha: LinhaPedido; detalhe: OrderDetail } | null> {
  const e = escopoDoPedido(promotorNaRequisicao(ctx.usuario), await ctx.usuariosVisiveis(), await ctx.carteira());
  const { rows } = await db.query<LinhaPedido>(
    `select ${COLUNAS} from vendedor.pedido p ${JUNCAO_ITENS} ${FATURAMENTO_LIGADO ? JUNCAO_FATURAMENTO : ''}
      where p.id = $1 and p.deleted_at is null
        and ($2::uuid[] is null or p.vendedor_id = any($2::uuid[]))
        and ($3::uuid[] is null or p.cliente_id = any($3::uuid[]))
      ${bloquear ? 'for update of p' : ''}`,
    [id, e.vendedores, e.clientes],
  );
  const linha = rows[0];
  if (!linha) return null;
  const itens = (
    await db.query<LinhaItem>(
      `select id, produto_id, produto_sku, produto_nome, quantidade, preco_tabela_cents::float8 as preco_tabela_cents, desconto_pct::float8 as desconto_pct,
              total_cents::float8 as total_cents, unidade, fator, acrescimo_pct::float8 as acrescimo_pct,
              desconto_unitario_cents::float8 as desconto_unitario_cents, acrescimo_unitario_cents::float8 as acrescimo_unitario_cents, ajuste_em, aplicacao, marca,
              v_icms_st_cents::float8 as v_icms_st_cents, v_ipi_cents::float8 as v_ipi_cents, v_desconto_suframa_cents::float8 as v_desconto_suframa_cents${FATURAMENTO_LIGADO ? ', quantidade_faturada, quantidade_base' : ''}
         from vendedor.pedido_item where pedido_id = $1 and deleted_at is null order by sequencia`,
      [id],
    )
  ).rows;
  const eventos = (
    await db.query<LinhaEvento>(
      `select para, autor_nome, motivo, acima_do_nivel, to_char(ocorrido_em at time zone 'UTC', ${UTC}) as ocorrido_em
         from vendedor.pedido_evento where pedido_id = $1 and deleted_at is null order by ocorrido_em, created_at, (de is not null)`,
      [id],
    )
  ).rows;
  const faturamento = FATURAMENTO_LIGADO ? await lerNotasDoPedido(db, id) : undefined;
  const doc = (await preVenda().lerDocumentos(db, [id], ctx.fuso())).get(id);
  const aprovacoes = await aprovacoesComNomes(tx, (await lerAprovacoes(db, [id])).get(id) ?? []);
  return { linha, detalhe: { ...paraDetalhe(linha, itens, eventos, ctx.usuario.perfil, ctx.parametros(), faturamento, aprovacoes), ...camposPreVenda(doc, linha.status) } };
}

/** T-0054: notas de faturamento e de devolução do pedido (detalhe; o resumo vem das colunas do pedido). */
export async function lerNotasDoPedido(db: ClienteBanco, id: string): Promise<{ notas: LinhaNotaFaturamento[]; devolucoes: LinhaNotaDevolucao[] }> {
  const notas = (
    await db.query<LinhaNotaFaturamento>(
      `select nota_numero, nota_serie, nota_chave_acesso, to_char(faturado_em at time zone 'UTC', ${UTC}) as faturado_em, parcial, nota_total_cents::float8 as nota_total_cents,
              coalesce((select sum((x->>'quantidade')::numeric) from jsonb_array_elements(itens) x), 0) as unidades
         from vendedor.pedido_faturamento where pedido_id = $1 and deleted_at is null and cancelada_em is null order by faturado_em, created_at`,
      [id],
    )
  ).rows;
  const devolucoes = !DEVOLUCAO_LIGADA ? [] : (
    await db.query<LinhaNotaDevolucao>(
      `select nota_numero, nota_serie, to_char(emitida_em at time zone 'UTC', ${UTC}) as emitida_em, total_cents::float8 as total_cents
         from vendedor.pedido_devolucao where pedido_id = $1 and deleted_at is null order by emitida_em, created_at`,
      [id],
    )
  ).rows;
  return { notas: notas.map((n) => ({ ...n, unidades: qtd(n.unidades) })), devolucoes };
}

// ---------- leitura ----------
/** GET /v1/vendedor/pedidos — `pedido.ver`; escopo igual ao do pull (próprios / equipe / tenant; promotor = carteira). */
export const rotaListarPedidos: RotaModulo = {
  metodo: 'GET',
  caminho: 'pedidos',
  acao: 'pedido.ver',
  carteira: 'filtrar_no_dominio',
  query: OrderListQuery,
  async executar(ctx) {
    await exigirLeituraDePedidos(ctx); // O-3: opção `promotor_ve_pedidos` (só afeta o promotor)
    const q = ctx.query as z.infer<typeof OrderListQuery>;
    const limite = q.limite ?? q.limit ?? 50;
    const e = escopoDoPedido(promotorNaRequisicao(ctx.usuario), await ctx.usuariosVisiveis(), await ctx.carteira());
    const status = (q.status ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter((s): s is OrderStatus => (ORDER_STATUSES as readonly string[]).includes(s));
    const cursor = q.cursor ? decodificarCursor(q.cursor) : null;
    // T-0071 §1.4 g: sem o parâmetro, a lista traz só pedidos (nenhum orçamento entra por engano em KPI, aprovação ou lista de pedidos)
    const tipo = q.tipo ?? 'pedido';
    // filtros de id fora do formato nunca casam com nada (e não podem estourar o cast uuid do banco)
    if ((q.seller_id && !UUID.test(q.seller_id)) || (q.branch_id && !UUID.test(q.branch_id)) || (q.customer_id && !UUID.test(q.customer_id))) return { itens: [], proximo_cursor: null };
    if (q.cursor && !cursor) throw new ErroRegraNegocio('CURSOR_INVALIDO', 'Cursor inválido: recarregue a lista.');
    return ctx.comTenant(async (db, tx) => {
      const fuso = ctx.fuso(); // fuso do tenant vem do SDK (sem ler plataforma.*)
      const busca = q.q?.trim() ? `%${escaparLike(q.q.trim())}%` : null;
      const valores = [e.vendedores, e.clientes, status.length > 0 ? status : null, q.seller_id ?? null, q.customer_id ?? null, q.from ?? null, q.to ?? null, busca, limite + 1, fuso, cursor?.createdAt ?? null, cursor?.id ?? null, tipo === 'todos' ? null : tipo, tipo === 'orcamento' ? (q.situacao ?? null) : null, q.por_status === '1', q.branch_id ?? null, q.sem_pendentes === '1'];
      const filtro = `where p.deleted_at is null
            and ($1::uuid[] is null or p.vendedor_id = any($1::uuid[]))
            and ($2::uuid[] is null or p.cliente_id = any($2::uuid[]))
            and ($3::text[] is null or p.status = any($3::text[]))
            and ($4::uuid is null or p.vendedor_id = $4)
            and ($5::uuid is null or p.cliente_id = $5)
            and ((($6::date is null or p.created_at >= ($6::date)::timestamp at time zone $10)
                  and ($7::date is null or p.created_at < (($7::date) + 1)::timestamp at time zone $10))
                 or ($15::boolean and ($6::date is not null or $7::date is not null)
                     and exists (select 1 from vendedor.pedido_evento ev
                                  where ev.tenant_id = p.tenant_id and ev.pedido_id = p.id and ev.deleted_at is null and ev.de is not null
                                    and ($6::date is null or ev.ocorrido_em >= ($6::date)::timestamp at time zone $10)
                                    and ($7::date is null or ev.ocorrido_em < (($7::date) + 1)::timestamp at time zone $10))))
            and ($8::text is null or p.cliente_nome ilike $8 or p.numero ilike $8)
            and ($13::text is null or p.tipo = $13)
            and ($14::text is null or ${SQL_SITUACAO_ORCAMENTO} = $14)
            and ($16::uuid is null or p.filial_id = $16)
            and (not $17::boolean or p.status <> 'pending_approval')`;
      const { rows } = await db.query<LinhaPedido>(
        `select ${COLUNAS} from vendedor.pedido p ${JUNCAO_ITENS} ${FATURAMENTO_LIGADO ? JUNCAO_FATURAMENTO : ''}
          ${filtro}
            and ($11::timestamptz is null or (p.created_at, p.id) < ($11::timestamptz, $12::uuid))
          order by p.created_at desc, p.id desc
          limit $9`,
        valores,
      );
      // §P6 (regra 3): quantidade do filtro inteiro, só na primeira página e só a pedido (`totais=1`); mesmo filtro e mesmo escopo da lista.
      let total_filtro: { quantidade: number } | undefined;
      if (q.totais === '1' && !cursor) {
        const t = (
          await db.query<{ quantidade: number }>(
            `select count(*)::int as quantidade
               from vendedor.pedido p
               ${filtro}
                and ($9::int is not null and ($11::timestamptz is null or $12::uuid is not null))`,
            valores,
          )
        ).rows[0];
        total_filtro = { quantidade: Number(t?.quantidade ?? 0) };
      }
      const pagina = rows.slice(0, limite);
      const ultimo = pagina[pagina.length - 1];
      const docs = await preVenda().lerDocumentos(db, pagina.map((l) => l.id), fuso);
      const aprovacoes = await lerAprovacoes(db, pagina.filter((l) => l.status === 'pending_approval' || l.status === 'approved' || l.status === 'rejected' || l.status === 'cancelled').map((l) => l.id));
      const nomes = await nomesDosDecisores(tx, [...aprovacoes.values()].flat());
      const vendedorIds = [...new Set(pagina.map((l) => l.vendedor_id).filter(Boolean))];
      const codigosVendedor = new Map<string, string>();
      if (vendedorIds.length > 0 && typeof tx.consultar === 'function') {
        try {
          const cad = await tx.consultar(CONSULTA_CADASTRO_RESUMO, { cliente_ids: [], produto_ids: [], usuario_ids: vendedorIds });
          for (const u of cad?.usuarios ?? []) {
            if (u.external_id && u.external_id.trim()) codigosVendedor.set(u.id, u.external_id.trim());
          }
        } catch (err) {
          if (!ehConsultaIndisponivel(err)) throw err;
        }
      }
      return {
        itens: pagina.map((l) => ({
          ...paraOrder(
            codigosVendedor.has(l.vendedor_id) ? { ...l, vendedor_codigo: codigosVendedor.get(l.vendedor_id)! } : l,
            ctx.parametros(),
            ctx.usuario.perfil,
            comNomesDosDecisores(aprovacoes.get(l.id) ?? [], nomes),
          ),
          ...camposPreVenda(docs.get(l.id), l.status),
        })),
        proximo_cursor: rows.length > limite && ultimo ? codificarCursor(ultimo.created_at, ultimo.id) : null,
        ...(total_filtro ? { total_filtro } : {}),
      };
    });
  },
};

/** GET /v1/vendedor/pedidos/:id — detalhe com itens, histórico, cliente (retrato) e `aprovacao`; fora do escopo = 404. */
export const rotaVerPedido: RotaModulo = {
  metodo: 'GET',
  caminho: 'pedidos/:id',
  acao: 'pedido.ver',
  carteira: 'filtrar_no_dominio',
  params: ParamsPedido,
  async executar(ctx) {
    await exigirLeituraDePedidos(ctx); // O-3
    const { id } = ctx.params as z.infer<typeof ParamsPedido>;
    return ctx.comTenant(async (db, tx) => {
      const r = await carregarDetalhe(ctx, db, tx, id);
      if (!r) throw new ErroNaoEncontrado(...NAO_ENCONTRADO);
      return r.detalhe;
    });
  },
};

/**
 * GET /v1/vendedor/alcadas — política vigente montada dos parâmetros (só leitura; mesma do aparelho).
 * RN-PRO-01 / T-0035: sem o promotor (a política de desconto de pedido não lhe diz respeito); por `perfis`, não por `pedido.ver`.
 */
export const PERFIS_ALCADAS = ['vendedor', 'supervisor', 'gerente', 'analista', 'assistente', 'admin'] as const;
export const rotaAlcadas: RotaModulo = {
  metodo: 'GET',
  caminho: 'alcadas',
  perfis: [...PERFIS_ALCADAS],
  carteira: 'nao_se_aplica',
  async executar(ctx): Promise<AlcadaApi> {
    const p = politicaDosParametros({ ...ctx.parametros() });
    const n = niveisDosParametros({ ...ctx.parametros() });
    return { seller_pct: p.seller_pct, supervisor_pct: p.supervisor_pct, manager_pct: p.manager_pct, above_manager: p.above_manager, exceptions: [], aprovador_credito: n.credito, aprovador_inadimplencia: n.inadimplencia, aprovador_estoque: n.estoque };
  },
};

// ---------- decisão ----------
async function nomesEExternos(tx: TransacaoTenant, pedido: LinhaPedido, eu: string) {
  return tx.consultar(CONSULTA_CADASTRO_RESUMO, { cliente_ids: [pedido.cliente_id], produto_ids: [], usuario_ids: [...new Set([eu, pedido.vendedor_id])] });
}

const AUDITORIA_DA_DECISAO = { aprovar: 'pedido.aprovar', devolver: 'pedido.rejeitar', recusar: 'pedido.recusar' } as const;

/**
 * POST pedidos/:id/aprovar | rejeitar | recusar (`pedido.aprovar`; T-0184 §3). `rejeitar` DEVOLVE ao vendedor (`rejected`) e `recusar`
 * cancela (`cancelled`, P6 A). Cada decisão trava a linha do pedido (`for update`): repetir a mesma decisão devolve o estado atual, sem efeito.
 * Corpo: aprovar `{ comentario?, motivo_aprovacao? }`; rejeitar e recusar `{ motivo (texto livre, RN-GES-08), motivo_aprovacao? }`.
 * Sem `motivo_aprovacao` no corpo, a decisão vale para todas as aprovações pendentes que o perfil decide (P3 B); aprovar com sobra deixa o pedido pendente (P7).
 */
function decidir(decisao: DecisaoAprovador): RotaModulo {
  return {
    metodo: 'POST',
    caminho: `pedidos/:id/${ROTA_DA_DECISAO[decisao]}`,
    acao: 'pedido.aprovar',
    carteira: 'filtrar_no_dominio',
    params: ParamsPedido,
    corpo: CORPO_DA_DECISAO[decisao],
    async executar(ctx): Promise<DecisaoAprovacaoResposta> {
      const { id } = ctx.params as z.infer<typeof ParamsPedido>;
      const corpo = ctx.corpo as AprovarPedidoRequest & Partial<RejeitarPedidoRequest>;
      const eu = ctx.usuario.id;
      const agora = ctx.agora().toISOString();
      return ctx.comTenant(async (db, tx) => {
        // 1) escopo (RN-CORE-04) com trava de linha: duas decisões ao mesmo tempo viram uma e a repetição
        const atual = await carregarDetalhe(ctx, db, tx, id, true);
        if (!atual) throw new ErroNaoEncontrado(...NAO_ENCONTRADO);
        const { linha } = atual;
        const lidas = (await lerAprovacoes(db, [id])).get(id) ?? [];
        const resposta = async (status: OrderStatus): Promise<DecisaoAprovacaoResposta> => ({ status, aprovacoes: await aprovacoesComNomes(tx, (await lerAprovacoes(db, [id])).get(id) ?? []) });
        // 2) regra pura (RN-GES-08, RN-GES-04, RN-VEN-10, RN-VEN-30)
        const r = decidirAprovacao({ status: linha.status, aprovacoes: lidas, perfil: ctx.usuario.perfil, promotor: promotorNaRequisicao(ctx.usuario), decisao, nivel_do_pedido: linha.nivel_aprovacao as NivelAprovacao | null, motivo: corpo.motivo_aprovacao, texto: decisao === 'aprovar' ? corpo.comentario : corpo.motivo, decisor_id: eu, pedido: linha });
        if (r.tipo === 'recusa') throw new ErroHttpModulo(r.http === 403 ? 403 : 422, r.codigo, r.mensagem);
        if (r.tipo === 'repetida') return resposta(linha.status);
        const ciclo = Number((await db.query<{ c: number }>('select aprovacao_ciclo::int as c from vendedor.pedido where id = $1', [id])).rows[0]?.c ?? 1);
        // 3) persiste o resultado: a linha sintetizada pelo domínio (pedido sem linhas, API antiga) é inserida antes da decisão; depois as decisões e, se mudou, o pedido
        if (r.sintetizada) await gravarAprovacoes(db, id, ciclo, r.aprovacoes.map((a) => ({ motivo: a.motivo, nivel: a.nivel, texto: '' })));
        await gravarDecisoes(db, id, ciclo, r.mudancas, eu, agora, r.motivo);
        const mudouDeStatus = r.para !== 'pending_approval';
        const pendentesDepois = r.aprovacoes.filter((a) => r.pendentes.includes(a.motivo));
        const nivel = (maiorNivel(pendentesDepois.map((a) => a.nivel)) ?? linha.nivel_aprovacao) as NivelAprovacao;
        if (mudouDeStatus) {
          await db.query(
            `update vendedor.pedido set status = $2, decidido_por_id = $3, decidido_em = $4, motivo_rejeicao = $5 where id = $1`,
            [id, r.para, eu, agora, r.para === 'approved' ? linha.motivo_rejeicao : r.motivo],
          );
        } else {
          await db.query('update vendedor.pedido set nivel_aprovacao = $2 where id = $1', [id, nivel]);
        }
        const cad = await nomesEExternos(tx, linha, eu);
        const autor = cad.usuarios.find((u) => u.id === eu);
        if (mudouDeStatus) {
          await db.query(
            `insert into vendedor.pedido_evento (tenant_id, pedido_id, de, para, autor_id, autor_nome, autor_perfil, motivo, nivel, acima_do_nivel, ocorrido_em)
             values (plataforma.tenant_atual(), $1, 'pending_approval', $2, $3, $4, $5, $6, $7, $8, $9)`,
            [id, r.para, eu, autor?.nome ?? null, ctx.usuario.perfil, r.motivo ?? (r.para === 'approved' ? 'Aprovado' : null), nivel, r.acima_do_nivel, agora],
          );
        }
        await tx.auditar({
          acao: AUDITORIA_DA_DECISAO[decisao],
          entidade: 'pedido',
          entidade_id: id,
          antes: { status: 'pending_approval', nivel: linha.nivel_aprovacao },
          depois: { status: r.para, acima_do_nivel: r.acima_do_nivel, motivos: r.mudancas.map((m) => m.motivo) },
        });
        for (const m of r.mudancas) {
          // o texto da decisão fica na linha da aprovação, não no log
          await tx.auditar({ acao: 'pedido.aprovacao_decidida', entidade: 'pedido', entidade_id: id, antes: { motivo: m.motivo, estado: 'pendente' }, depois: { motivo: m.motivo, decisao: m.estado } });
          await tx.publicar(
            EVENTO_PEDIDO_APROVACAO_DECIDIDA,
            { pedido_id: id, vendedor_id: linha.vendedor_id, ciclo, motivo: m.motivo, decisao: m.estado, autor_id: eu, decidida_em: agora, texto: m.estado === 'encerrada' ? null : r.motivo },
            id,
          );
        }
        if (mudouDeStatus) {
          await tx.publicar(
            EVENTO_PEDIDO_STATUS_ALTERADO,
            { pedido_id: id, vendedor_id: linha.vendedor_id, de: 'em_aprovacao', para: statusDoContrato(r.para), alterado_em: agora, autor_id: eu, motivo: r.motivo, pedido_numero: linha.numero },
            id,
          );
          if (r.para === 'approved') await tx.publicar(EVENTO_PEDIDO_APROVADO, await payloadAprovado(db, tx, id, agora), id);
        }
        return resposta(r.para);
      });
    },
  };
}

export const rotaAprovarPedido = decidir('aprovar');
/** Devolver ao vendedor (`rejected`): o nome da rota é o de sempre para o app Gestão anterior seguir funcionando. */
export const rotaRejeitarPedido = decidir('devolver');
/** Rejeitar de vez (`cancelled`, final). */
export const rotaRecusarPedido = decidir('recusar');

// ---------- cancelar ----------
/**
 * T-0114: pedido já enviado ao ERP (conector aceita). O status NÃO muda: fica "cancelamento solicitado" (motivo_cancelamento
 * preenchido + status de envio) até o retorno `cancelado` do ERP (integracao.pedido.retorno_erp@1) levar a 'cancelled'.
 * Repetição (reenvio da fila) não republica o evento. O evento sai com enviado_ao_erp = true.
 */
async function solicitarCancelamentoAoErp(
  ctx: ContextoBase, db: ClienteBanco, tx: TransacaoTenant, id: string, linha: LinhaPedido, motivo: string | null, agora: string,
): Promise<{ id: string; status: string; cancelamento_solicitado: true }> {
  const ja = (await db.query<{ motivo_cancelamento: string | null }>('select motivo_cancelamento from vendedor.pedido where id = $1', [id])).rows[0];
  const resposta = { id, status: linha.status, cancelamento_solicitado: true as const };
  if (ja?.motivo_cancelamento !== null && ja?.motivo_cancelamento !== undefined) return resposta;
  await db.query('update vendedor.pedido set motivo_cancelamento = $2 where id = $1', [id, motivo ?? 'Cancelamento solicitado']);
  await tx.auditar({ acao: 'pedido.cancelar', entidade: 'pedido', entidade_id: id, antes: { status: linha.status }, depois: { status: linha.status, cancelamento_solicitado: true } });
  await tx.publicar(
    EVENTO_PEDIDO_CANCELADO,
    { tenant_id: ctx.usuario.tenant_id, pedido_id: id, numero: linha.numero ?? null, external_id: linha.numero_erp ?? null, enviado_ao_erp: true, motivo, cancelado_por: ctx.usuario.id, cancelado_em: agora },
    id,
  );
  return resposta;
}

/**
 * POST /v1/vendedor/pedidos/:id/cancelar — `pedido.cancelar` (promotor 403). RN-VEN-CANCELAR-APOS-ENVIO: enviado ao ERP ou
 * posterior → 422 (cancele no ERP). Antes do envio (inclui aprovado, P-2) → 200, com histórico, auditoria e evento.
 */
export const rotaCancelarPedido: RotaModulo = {
  metodo: 'POST',
  caminho: 'pedidos/:id/cancelar',
  acao: 'pedido.cancelar',
  carteira: 'filtrar_no_dominio',
  params: ParamsPedido,
  corpo: CorpoCancelar,
  async executar(ctx) {
    const { id } = ctx.params as z.infer<typeof ParamsPedido>;
    const motivo = ((ctx.corpo as { motivo?: string }).motivo ?? '').trim() || null;
    const agora = ctx.agora().toISOString();
    return ctx.comTenant(async (db, tx) => {
      const atual = await carregarDetalhe(ctx, db, tx, id, true);
      if (!atual) throw new ErroNaoEncontrado(...NAO_ENCONTRADO);
      const { linha } = atual;
      if (linha.status === 'cancelled') return { id, status: 'cancelled' };
      // RN-VEN-31 (exceção T-0114): depois do envio só cancela se o conector aceita; a API consulta na hora (sem cópia).
      // Integração sem licença/indisponível = não aceita (422 da regra atual).
      let erpAceitaCancelamento = false;
      if (enviadoAoErp(linha.status)) {
        try {
          erpAceitaCancelamento = (await tx.consultar(CONSULTA_CANCELAMENTO_ERP, {}, { licenca: 'tenant' })).aceita;
        } catch (e) {
          if (!ehConsultaIndisponivel(e)) throw e;
        }
      }
      const v = verificarCancelamento(linha.status, { erpAceitaCancelamento });
      if (!v.ok) throw new ErroRegraNegocio(v.codigo, v.mensagem);
      if (v.solicitado_ao_erp) return solicitarCancelamentoAoErp(ctx, db, tx, id, linha, motivo, agora);
      await db.query("update vendedor.pedido set status = 'cancelled', motivo_cancelamento = $2 where id = $1", [id, motivo]);
      const cad = await tx.consultar(CONSULTA_CADASTRO_RESUMO, { cliente_ids: [], produto_ids: [], usuario_ids: [ctx.usuario.id] });
      await db.query(
        `insert into vendedor.pedido_evento (tenant_id, pedido_id, de, para, autor_id, autor_nome, autor_perfil, motivo, nivel, acima_do_nivel, ocorrido_em)
         values (plataforma.tenant_atual(), $1, $2, 'cancelled', $3, $4, $5, $6, null, false, $7)`,
        [id, linha.status, ctx.usuario.id, cad.usuarios[0]?.nome ?? null, ctx.usuario.perfil, motivo ?? 'Cancelado', agora],
      );
      const orcamento = (await preVenda().lerDocumentos(db, [id], ctx.fuso())).get(id)?.tipo === 'orcamento';
      await tx.auditar({ acao: 'pedido.cancelar', entidade: 'pedido', entidade_id: id, antes: { status: linha.status }, depois: { status: 'cancelled', ...(orcamento ? { tipo: 'orcamento' } : {}) } });
      // RN-VEN-32: orçamento não publica evento de pedido (nunca foi para metas, Gestor nem fila do ERP)
      if (orcamento) return { id, status: 'cancelled' };
      await tx.publicar(
        EVENTO_PEDIDO_STATUS_ALTERADO,
        { pedido_id: id, vendedor_id: linha.vendedor_id, de: statusDoContrato(linha.status), para: 'cancelado', alterado_em: agora, autor_id: ctx.usuario.id, motivo, pedido_numero: linha.numero },
        id,
      );
      // T-0114: o Hub devolve o cancelamento ao ERP (conectores que aceitam). Mesma transação: ou tudo, ou nada.
      await tx.publicar(
        EVENTO_PEDIDO_CANCELADO,
        { tenant_id: ctx.usuario.tenant_id, pedido_id: id, numero: linha.numero ?? null, external_id: linha.numero_erp ?? null, enviado_ao_erp: false, motivo, cancelado_por: ctx.usuario.id, cancelado_em: agora },
        id,
      );
      return { id, status: 'cancelled' };
    });
  },
};

/**
 * T-0246 (RN-VEN-49): POST /v1/vendedor/pedidos/simular-impostos — `pedido.criar` (Promotor recebe 403, Regra 7).
 * Executa a simulação fiscal por fora (ICMS-ST, IPI e Desconto SUFRAMA) em centavos inteiros.
 */
export const rotaSimularImpostosPedido: RotaModulo = {
  metodo: 'POST',
  caminho: 'pedidos/simular-impostos',
  acao: 'pedido.criar',
  carteira: 'nao_se_aplica',
  corpo: SimularImpostosVendedorEntradaSchema,
  async executar(ctx) {
    if (promotorNaRequisicao(ctx.usuario)) {
      throw new ErroHttpModulo(403, 'PROMOTOR_SEM_PEDIDO', 'Promotor não tem acesso à simulação fiscal de pedidos.');
    }
    const corpo = ctx.corpo as z.infer<typeof SimularImpostosVendedorEntradaSchema>;
    const resultado = simularImpostosPedidoLocal({ itens: corpo.itens, origem: 'local' });
    return SimularImpostosVendedorSaidaSchema.parse(resultado);
  },
};
