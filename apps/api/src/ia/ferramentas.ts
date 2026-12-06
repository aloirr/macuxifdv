/**
 * As 5 ferramentas determinísticas fechadas do Assistente IA (`RN-IA-08`, `RN-IA-09`, `RN-CORE-18`, `RN-VEN-15`, `RN-VEN-42`):
 *   1. `buscar_clientes_carteira`
 *   2. `ler_historico_compras_cliente`
 *   3. `buscar_produtos_catalogo` (PROIBIDO retornar custo, margem ou markup — RN-CORE-18)
 *   4. `sugerir_cross_sell_e_mix`
 *   5. `montar_rascunho_orcamento` (zero aritmética do LLM; tudo em centavos inteiros + Caixa Master RN-VEN-15 + Alertas RN-VEN-42)
 *
 * Toda leitura acontece no servidor sob RLS (`comTenant`) e escopo de carteira do usuário autenticado.
 */
import type {
  AlertaRascunhoIa,
  ClienteBanco,
  ItemRascunhoIa,
  RascunhoOrcamentoIaResposta,
} from '@macuxi/platform-sdk';
import type { DefinicaoFerramentaIa } from './provedores';

export interface ClienteCarteiraIa {
  readonly id: string;
  readonly codigo: string;
  readonly nome: string;
  readonly filial_id: string;
  readonly tabela_preco_id: string | null;
  readonly tabela_preco_nome: string;
  readonly bloqueado: boolean;
  readonly cadastro_incompleto: boolean;
  readonly limite_disponivel_cents: number | null;
  readonly inadimplente: boolean;
}

export interface ProdutoCatalogoIa {
  readonly product_id: string;
  readonly sku: string;
  readonly nome: string;
  readonly aplicacao: string | null;
  readonly unidade_base: string;
  readonly caixa_master_unidade: string | null;
  readonly caixa_master_fator: number | null;
  /** Preço unitário oficial da tabela (unidade base, centavos inteiros — RN-VEN-15). */
  readonly preco_unitario_cents: number;
  /** Preço próprio opcional da Caixa Master na tabela de preço (RN-CAT-20 / Frente B); ausente usa UN × fator. */
  readonly preco_caixa_master_cents?: number | null;
  readonly estoque_disponivel_base: number | null;
  /** Nunca inclui custo, margem, markup ou lucro (RN-CORE-18). */
}

export interface HistoricoCompraIa {
  readonly cliente_id: string;
  readonly total_pedidos: number;
  readonly ticket_medio_cents: number;
  readonly top_produtos: readonly {
    product_id: string;
    sku: string;
    nome: string;
    unidade_habitual: string;
    quantidade_media: number;
  }[];
}

export interface FonteDadosFerramentasIa {
  buscarClientesCarteira(
    db: ClienteBanco,
    carteira: 'tenant' | ReadonlySet<string>,
    termo: string | undefined,
    limite: number,
  ): Promise<ClienteCarteiraIa[]>;
  lerHistoricoComprasCliente(
    db: ClienteBanco,
    clienteId: string,
    ultimosPedidos: number,
  ): Promise<HistoricoCompraIa>;
  buscarProdutosCatalogo(
    db: ClienteBanco,
    cliente: ClienteCarteiraIa,
    consulta: string,
    somenteComEstoque: boolean,
    limite: number,
  ): Promise<ProdutoCatalogoIa[]>;
  sugerirCrossSellEMix(
    db: ClienteBanco,
    cliente: ClienteCarteiraIa,
    modo: 'cross_sell_ultima_compra' | 'mix_valor_alvo' | 'complementar_itens',
    productIdsBase: readonly string[],
    valorAlvoCents?: number,
  ): Promise<ProdutoCatalogoIa[]>;
  buscarProdutosPorIds(
    db: ClienteBanco,
    cliente: ClienteCarteiraIa,
    productIds: readonly string[],
  ): Promise<ProdutoCatalogoIa[]>;
  buscarPagamentoPadrao(
    db: ClienteBanco,
  ): Promise<{
    forma_pagamento_id: string | null;
    forma_pagamento_nome: string | null;
    prazo_pagamento_id: string | null;
    prazo_pagamento_nome: string | null;
  }>;
}

export const DEFINICOES_FERRAMENTAS_IA: readonly DefinicaoFerramentaIa[] = Object.freeze([
  {
    nome: 'buscar_clientes_carteira',
    descricao: 'Busca clientes autorizados da carteira do vendedor por nome fantasia, razão social ou código.',
    parametrosSchema: {
      type: 'object',
      properties: {
        termo: { type: 'string', description: 'Nome ou código parcial do cliente' },
        limite: { type: 'integer', minimum: 1, maximum: 10 },
      },
    },
  },
  {
    nome: 'ler_historico_compras_cliente',
    descricao: 'Lê o resumo dos últimos pedidos, ticket médio e produtos mais comprados do cliente autorizado.',
    parametrosSchema: {
      type: 'object',
      required: ['cliente_id'],
      properties: {
        cliente_id: { type: 'string', format: 'uuid' },
        ultimos_pedidos: { type: 'integer', minimum: 1, maximum: 10 },
      },
    },
  },
  {
    nome: 'buscar_produtos_catalogo',
    descricao: 'Busca produtos ativos no catálogo e na tabela de preço do cliente, com preço unitário em centavos, Caixa Master e estoque (sem custo).',
    parametrosSchema: {
      type: 'object',
      required: ['cliente_id', 'consulta'],
      properties: {
        cliente_id: { type: 'string', format: 'uuid' },
        consulta: { type: 'string' },
        somente_com_estoque: { type: 'boolean' },
        limite: { type: 'integer', minimum: 1, maximum: 20 },
      },
    },
  },
  {
    nome: 'sugerir_cross_sell_e_mix',
    descricao: 'Sugere produtos complementares (cross-sell da última compra) ou candidatos para compor um mix por valor alvo na tabela do cliente.',
    parametrosSchema: {
      type: 'object',
      required: ['cliente_id', 'modo'],
      properties: {
        cliente_id: { type: 'string', format: 'uuid' },
        modo: { type: 'string', enum: ['cross_sell_ultima_compra', 'mix_valor_alvo', 'complementar_itens'] },
        product_ids_base: { type: 'array', items: { type: 'string' } },
        valor_alvo_cents: { type: 'integer', minimum: 100 },
      },
    },
  },
  {
    nome: 'montar_rascunho_orcamento',
    descricao: 'Monta e valida deterministicamente o rascunho de orçamento em centavos, aplicando preço por unidade base, Caixa Master (RN-VEN-15) e Alertas (RN-VEN-42).',
    parametrosSchema: {
      type: 'object',
      required: ['cliente_id', 'itens'],
      properties: {
        cliente_id: { type: 'string', format: 'uuid' },
        frete_tipo: { type: 'string', enum: ['CIF', 'FOB'] },
        nao_encontrados: { type: 'array', items: { type: 'string' } },
        itens: {
          type: 'array',
          minItems: 1,
          items: {
            type: 'object',
            required: ['product_id', 'unidade', 'quantidade'],
            properties: {
              product_id: { type: 'string', format: 'uuid' },
              unidade: { type: 'string' },
              quantidade: { type: 'number', minimum: 0.01 },
              justificativa_curta: { type: 'string' },
            },
          },
        },
      },
    },
  },
]);

/**
 * Monta o rascunho de orçamento 100% determinístico em centavos (RN-IA-08, RN-IA-09, RN-VEN-15, RN-VEN-42).
 * Zero aritmética vinda do LLM: preço unitário e fator de Caixa Master vêm exclusivamente do cadastro oficial.
 */
export function montarRascunhoDeterministico(entrada: {
  telemetriaId: string;
  cliente: ClienteCarteiraIa;
  produtosPorId: ReadonlyMap<string, ProdutoCatalogoIa>;
  itensSolicitados: readonly {
    product_id: string;
    unidade: string;
    quantidade: number;
    justificativa_curta?: string;
  }[];
  freteTipo?: 'CIF' | 'FOB';
  pagamento: {
    forma_pagamento_id: string | null;
    forma_pagamento_nome: string | null;
    prazo_pagamento_id: string | null;
    prazo_pagamento_nome: string | null;
  };
  naoEncontrados?: readonly string[];
  cotaUsuario: { usado_mes: number; limite_mes: number };
}): Omit<RascunhoOrcamentoIaResposta, 'telemetria_id'> & { telemetria_id: string } {
  const alertas: AlertaRascunhoIa[] = [];
  const itens: ItemRascunhoIa[] = [];
  const naoEncontrados = [...(entrada.naoEncontrados ?? [])].slice(0, 10);

  if (entrada.cliente.bloqueado) {
    alertas.push({
      tipo: 'inadimplencia',
      severidade: 'perigo',
      mensagem: 'Cliente bloqueado: permitido apenas salvar como orçamento para revisão.',
    });
  }
  if (entrada.cliente.inadimplente && !entrada.cliente.bloqueado) {
    alertas.push({
      tipo: 'inadimplencia',
      severidade: 'aviso',
      mensagem: 'Cliente possui títulos em aberto.',
    });
  }
  if (entrada.cliente.cadastro_incompleto) {
    alertas.push({
      tipo: 'cadastro_incompleto',
      severidade: 'aviso',
      mensagem: 'Cadastro do cliente incompleto; revise os dados antes de confirmar.',
    });
  }

  let itensSemEstoque = 0;

  for (const sol of entrada.itensSolicitados) {
    const prod = entrada.produtosPorId.get(sol.product_id);
    if (!prod) continue;
    const qtd = Math.max(0.01, Number(sol.quantidade));
    const unidadePedida = sol.unidade.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10) || prod.unidade_base;
    const caixaMasterNormalizada = prod.caixa_master_unidade?.trim().toUpperCase() || null;
    const usaCaixaMaster =
      Boolean(caixaMasterNormalizada) &&
      Boolean(prod.caixa_master_fator && prod.caixa_master_fator > 1) &&
      unidadePedida === caixaMasterNormalizada;

    const unidadeFinal = usaCaixaMaster ? caixaMasterNormalizada! : prod.unidade_base;
    const fator = usaCaixaMaster ? Math.max(1, Math.round(prod.caixa_master_fator!)) : 1;
    const embalagemRotulo = usaCaixaMaster ? `${unidadeFinal} c/ ${fator} (Caixa Master)` : unidadeFinal;

    // RN-CAT-20 / RN-VEN-15: Caixa Master usa preço próprio da tabela quando cadastrado; senão fallback UN × fator.
    const precoUnitarioCents = Math.max(0, Math.round(prod.preco_unitario_cents));
    const temPrecoProprioCaixaMaster =
      usaCaixaMaster && prod.preco_caixa_master_cents != null && prod.preco_caixa_master_cents > 0;
    const precoEmbalagemCents = temPrecoProprioCaixaMaster
      ? Math.round(prod.preco_caixa_master_cents!)
      : Math.round(precoUnitarioCents * fator);
    const quantidadeBase = Number((qtd * fator).toFixed(4));
    const subtotalCents = Math.round(precoEmbalagemCents * qtd);

    const estoqueSuficiente =
      prod.estoque_disponivel_base === null ? true : prod.estoque_disponivel_base >= quantidadeBase;
    if (!estoqueSuficiente) itensSemEstoque += 1;

    itens.push({
      product_id: prod.product_id,
      sku: prod.sku,
      nome: prod.nome,
      aplicacao: prod.aplicacao,
      unidade: unidadeFinal,
      embalagem_rotulo: embalagemRotulo,
      fator_embalagem: fator,
      quantidade: qtd,
      quantidade_base: quantidadeBase,
      preco_unitario_cents: precoUnitarioCents,
      preco_embalagem_cents: precoEmbalagemCents,
      subtotal_cents: subtotalCents,
      estoque_disponivel_base: prod.estoque_disponivel_base,
      estoque_suficiente: estoqueSuficiente,
      justificativa_curta: (sol.justificativa_curta?.trim() || 'Item compatível na tabela do cliente').slice(0, 160),
    });
  }

  if (itensSemEstoque > 0) {
    alertas.push({
      tipo: 'estoque',
      severidade: 'aviso',
      mensagem:
        itensSemEstoque === 1
          ? '1 item com quantidade acima do estoque disponível na filial.'
          : `${itensSemEstoque} itens com quantidade acima do estoque disponível na filial.`,
    });
  }

  const subtotalTabelaCents = itens.reduce((acc, it) => acc + it.subtotal_cents, 0);
  const descontosCents = 0;
  const totalCents = Math.max(0, subtotalTabelaCents - descontosCents);

  if (entrada.cliente.limite_disponivel_cents !== null && totalCents > entrada.cliente.limite_disponivel_cents) {
    alertas.push({
      tipo: 'credito',
      severidade: 'aviso',
      mensagem: 'Total estimado acima do limite de crédito disponível do cliente.',
    });
  }

  return {
    telemetria_id: entrada.telemetriaId,
    cliente: {
      id: entrada.cliente.id,
      codigo: entrada.cliente.codigo,
      nome: entrada.cliente.nome,
      filial_id: entrada.cliente.filial_id,
      tabela_preco_nome: entrada.cliente.tabela_preco_nome,
      bloqueado_so_orcamento: entrada.cliente.bloqueado,
    },
    forma_pagamento_id: entrada.pagamento.forma_pagamento_id,
    forma_pagamento_nome: entrada.pagamento.forma_pagamento_nome,
    prazo_pagamento_id: entrada.pagamento.prazo_pagamento_id,
    prazo_pagamento_nome: entrada.pagamento.prazo_pagamento_nome,
    frete_tipo: entrada.freteTipo ?? 'CIF',
    itens,
    subtotal_tabela_cents: subtotalTabelaCents,
    descontos_cents: descontosCents,
    total_cents: totalCents,
    alertas,
    nao_encontrados: naoEncontrados,
    cota_usuario: entrada.cotaUsuario,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Implementação SQL real sob RLS (`comTenant`) — ZERO custo/margem (`RN-CORE-18`)
// ---------------------------------------------------------------------------------------------------------------------

export const fonteDadosFerramentasIaNoBanco: FonteDadosFerramentasIa = {
  async buscarClientesCarteira(db, carteira, termo, limite) {
    const lim = Math.min(10, Math.max(1, Math.trunc(limite || 5)));
    const filtroCarteira = carteira === 'tenant' ? null : [...carteira];
    if (filtroCarteira && filtroCarteira.length === 0) return [];
    const q = termo?.trim() ? `%${termo.trim()}%` : null;
    const r = await db.query<{
      id: string;
      codigo: string;
      nome: string;
      filial_id: string;
      tabela_preco_id: string | null;
      tabela_preco_nome: string;
      bloqueado: boolean;
      cadastro_incompleto: boolean;
      limite_disponivel_cents: string | null;
      inadimplente: boolean;
    }>(
      `select c.id,
              coalesce(c.codigo_fdv, c.external_id, left(c.id::text, 8)) as codigo,
              coalesce(nullif(btrim(c.nome_fantasia), ''), c.razao_social) as nome,
              c.filial_id,
              tp.id as tabela_preco_id,
              coalesce(tp.nome, 'Tabela padrão') as tabela_preco_nome,
              coalesce(cf.bloqueado, false) as bloqueado,
              (c.documento is null or btrim(c.documento) = '') as cadastro_incompleto,
              cf.limite_disponivel_cents::text as limite_disponivel_cents,
              coalesce(cf.em_atraso, false) as inadimplente
         from core.cliente c
         left join core.cliente_financeiro cf on cf.cliente_id = c.id and cf.deleted_at is null
         left join lateral (
           select t.id, t.nome
             from catalogo.cliente_tabela_preco ct
             join catalogo.tabela_preco t on t.id = ct.tabela_preco_id and t.deleted_at is null and t.ativo
            where ct.cliente_id = c.id and ct.deleted_at is null
            order by ct.updated_at desc
            limit 1
         ) tp on true
        where c.deleted_at is null
          and c.ativo = true
          and ($1::uuid[] is null or c.id = any($1::uuid[]))
          and ($2::text is null or c.nome_fantasia ilike $2 or c.razao_social ilike $2 or c.codigo_fdv ilike $2 or c.external_id ilike $2)
        order by nome
        limit $3`,
      [filtroCarteira, q, lim],
    );
    return r.rows.map((row) => ({
      ...row,
      limite_disponivel_cents: row.limite_disponivel_cents !== null ? Number(row.limite_disponivel_cents) : null,
    }));
  },

  async lerHistoricoComprasCliente(db, clienteId, ultimosPedidos) {
    const lim = Math.min(10, Math.max(1, Math.trunc(ultimosPedidos || 5)));
    const resumo = await db.query<{ total_pedidos: string; ticket_medio_cents: string | null }>(
      `select count(*)::text as total_pedidos, round(avg(total_cents))::text as ticket_medio_cents
         from (
           select total_cents
             from vendedor.pedido
            where cliente_id = $1 and deleted_at is null and status <> 'cancelled'
            order by created_at desc
            limit $2
         ) p`,
      [clienteId, lim],
    );
    const itens = await db.query<{
      product_id: string;
      sku: string;
      nome: string;
      unidade_habitual: string;
      quantidade_media: string;
    }>(
      `select pi.produto_id as product_id,
              coalesce(pr.sku, left(pi.produto_id::text, 8)) as sku,
              coalesce(pr.nome, pi.produto_nome, 'Produto') as nome,
              coalesce(max(pi.unidade), 'UN') as unidade_habitual,
              round(avg(pi.quantidade)::numeric, 2)::text as quantidade_media
         from vendedor.pedido_item pi
         join vendedor.pedido p on p.id = pi.pedido_id and p.deleted_at is null
         left join core.produto pr on pr.id = pi.produto_id
        where p.cliente_id = $1 and pi.deleted_at is null and p.status <> 'cancelled'
        group by pi.produto_id, pr.sku, pr.nome, pi.produto_nome
        order by count(*) desc, sum(pi.quantidade) desc
        limit 10`,
      [clienteId],
    );
    return {
      cliente_id: clienteId,
      total_pedidos: Number(resumo.rows[0]?.total_pedidos ?? 0),
      ticket_medio_cents: Number(resumo.rows[0]?.ticket_medio_cents ?? 0),
      top_produtos: itens.rows.map((it) => ({
        ...it,
        quantidade_media: Number(it.quantidade_media),
      })),
    };
  },

  async buscarProdutosCatalogo(db, cliente, consulta, somenteComEstoque, limite) {
    const lim = Math.min(20, Math.max(1, Math.trunc(limite || 10)));
    const termo = `%${consulta.trim()}%`;
    // RN-CORE-18: consulta NUNCA seleciona custo_cents, margem ou lucro
    const r = await db.query<{
      product_id: string;
      sku: string;
      nome: string;
      aplicacao: string | null;
      unidade_base: string;
      caixa_master_unidade: string | null;
      caixa_master_fator: string | null;
      preco_unitario_cents: string;
      preco_caixa_master_cents: string | null;
      estoque_disponivel_base: string | null;
    }>(
      `select p.id as product_id,
              p.sku,
              p.nome,
              p.aplicacao,
              coalesce(upper(nullif(btrim(p.unidade), '')), 'UN') as unidade_base,
              p.caixa_master_unidade,
              p.caixa_master_quantidade::text as caixa_master_fator,
              tpi.preco_cents::text as preco_unitario_cents,
              tpi_cm.preco_cents::text as preco_caixa_master_cents,
              est.saldo::text as estoque_disponivel_base
         from core.produto p
         join lateral (
           select i.preco_cents
             from catalogo.tabela_preco_item i
            where i.produto_id = p.id
              and i.deleted_at is null
              and ($1::uuid is null or i.tabela_preco_id = $1)
              and (i.filial_id is null or i.filial_id = $2)
            order by (upper(btrim(i.unidade)) = coalesce(upper(nullif(btrim(p.unidade), '')), 'UN')) desc,
                     (i.filial_id = $2) desc,
                     i.updated_at desc
            limit 1
         ) tpi on true
         left join lateral (
           select i.preco_cents
             from catalogo.tabela_preco_item i
            where p.caixa_master_unidade is not null
              and i.produto_id = p.id
              and i.deleted_at is null
              and upper(btrim(i.unidade)) = upper(btrim(p.caixa_master_unidade))
              and ($1::uuid is null or i.tabela_preco_id = $1)
              and (i.filial_id is null or i.filial_id = $2)
            order by (i.filial_id = $2) desc, i.updated_at desc
            limit 1
         ) tpi_cm on true
         left join lateral (
           select sum(es.quantidade_disponivel) as saldo
             from catalogo.estoque_saldo es
             join catalogo.deposito d on d.id = es.deposito_id and d.deleted_at is null
            where es.produto_id = p.id and es.deleted_at is null and d.filial_id = $2
         ) est on true
        where p.deleted_at is null
          and p.ativo = true
          and (p.nome ilike $3 or p.sku ilike $3 or coalesce(p.aplicacao, '') ilike $3)
          and (not $4::boolean or coalesce(est.saldo, 0) > 0)
        order by p.nome
        limit $5`,
      [cliente.tabela_preco_id, cliente.filial_id, termo, Boolean(somenteComEstoque), lim],
    );
    return r.rows.map((row) => ({
      product_id: row.product_id,
      sku: row.sku,
      nome: row.nome,
      aplicacao: row.aplicacao,
      unidade_base: row.unidade_base,
      caixa_master_unidade: row.caixa_master_unidade,
      caixa_master_fator: row.caixa_master_fator !== null ? Number(row.caixa_master_fator) : null,
      preco_unitario_cents: Number(row.preco_unitario_cents),
      preco_caixa_master_cents: row.preco_caixa_master_cents !== null ? Number(row.preco_caixa_master_cents) : null,
      estoque_disponivel_base: row.estoque_disponivel_base !== null ? Number(row.estoque_disponivel_base) : null,
    }));
  },

  async sugerirCrossSellEMix(db, cliente, _modo, productIdsBase) {
    // Busca relacionados (oferece_junto) ou top itens com preço na tabela do cliente (sem custo — RN-CORE-18)
    const base = productIdsBase.length > 0 ? [...productIdsBase] : null;
    const r = await db.query<{
      product_id: string;
      sku: string;
      nome: string;
      aplicacao: string | null;
      unidade_base: string;
      caixa_master_unidade: string | null;
      caixa_master_fator: string | null;
      preco_unitario_cents: string;
      preco_caixa_master_cents: string | null;
      estoque_disponivel_base: string | null;
    }>(
      `select p.id as product_id,
              p.sku,
              p.nome,
              p.aplicacao,
              coalesce(upper(nullif(btrim(p.unidade), '')), 'UN') as unidade_base,
              p.caixa_master_unidade,
              p.caixa_master_quantidade::text as caixa_master_fator,
              tpi.preco_cents::text as preco_unitario_cents,
              tpi_cm.preco_cents::text as preco_caixa_master_cents,
              est.saldo::text as estoque_disponivel_base
         from core.produto p
         join lateral (
           select i.preco_cents
             from catalogo.tabela_preco_item i
            where i.produto_id = p.id
              and i.deleted_at is null
              and ($1::uuid is null or i.tabela_preco_id = $1)
              and (i.filial_id is null or i.filial_id = $2)
            order by (upper(btrim(i.unidade)) = coalesce(upper(nullif(btrim(p.unidade), '')), 'UN')) desc,
                     (i.filial_id = $2) desc,
                     i.updated_at desc
            limit 1
         ) tpi on true
         left join lateral (
           select i.preco_cents
             from catalogo.tabela_preco_item i
            where p.caixa_master_unidade is not null
              and i.produto_id = p.id
              and i.deleted_at is null
              and upper(btrim(i.unidade)) = upper(btrim(p.caixa_master_unidade))
              and ($1::uuid is null or i.tabela_preco_id = $1)
              and (i.filial_id is null or i.filial_id = $2)
            order by (i.filial_id = $2) desc, i.updated_at desc
            limit 1
         ) tpi_cm on true
         left join lateral (
           select sum(es.quantidade_disponivel) as saldo
             from catalogo.estoque_saldo es
             join catalogo.deposito d on d.id = es.deposito_id and d.deleted_at is null
            where es.produto_id = p.id and es.deleted_at is null and d.filial_id = $2
         ) est on true
        where p.deleted_at is null
          and p.ativo = true
          and ($3::uuid[] is null or p.id <> all($3::uuid[]))
        order by coalesce(est.saldo, 0) desc, p.nome
        limit 10`,
      [cliente.tabela_preco_id, cliente.filial_id, base],
    );
    return r.rows.map((row) => ({
      product_id: row.product_id,
      sku: row.sku,
      nome: row.nome,
      aplicacao: row.aplicacao,
      unidade_base: row.unidade_base,
      caixa_master_unidade: row.caixa_master_unidade,
      caixa_master_fator: row.caixa_master_fator !== null ? Number(row.caixa_master_fator) : null,
      preco_unitario_cents: Number(row.preco_unitario_cents),
      preco_caixa_master_cents: row.preco_caixa_master_cents !== null ? Number(row.preco_caixa_master_cents) : null,
      estoque_disponivel_base: row.estoque_disponivel_base !== null ? Number(row.estoque_disponivel_base) : null,
    }));
  },

  async buscarProdutosPorIds(db, cliente, productIds) {
    if (productIds.length === 0) return [];
    const r = await db.query<{
      product_id: string;
      sku: string;
      nome: string;
      aplicacao: string | null;
      unidade_base: string;
      caixa_master_unidade: string | null;
      caixa_master_fator: string | null;
      preco_unitario_cents: string;
      preco_caixa_master_cents: string | null;
      estoque_disponivel_base: string | null;
    }>(
      `select p.id as product_id,
              p.sku,
              p.nome,
              p.aplicacao,
              coalesce(upper(nullif(btrim(p.unidade), '')), 'UN') as unidade_base,
              p.caixa_master_unidade,
              p.caixa_master_quantidade::text as caixa_master_fator,
              tpi.preco_cents::text as preco_unitario_cents,
              tpi_cm.preco_cents::text as preco_caixa_master_cents,
              est.saldo::text as estoque_disponivel_base
         from core.produto p
         join lateral (
           select i.preco_cents
             from catalogo.tabela_preco_item i
            where i.produto_id = p.id
              and i.deleted_at is null
              and ($1::uuid is null or i.tabela_preco_id = $1)
              and (i.filial_id is null or i.filial_id = $2)
            order by (upper(btrim(i.unidade)) = coalesce(upper(nullif(btrim(p.unidade), '')), 'UN')) desc,
                     (i.filial_id = $2) desc,
                     i.updated_at desc
            limit 1
         ) tpi on true
         left join lateral (
           select i.preco_cents
             from catalogo.tabela_preco_item i
            where p.caixa_master_unidade is not null
              and i.produto_id = p.id
              and i.deleted_at is null
              and upper(btrim(i.unidade)) = upper(btrim(p.caixa_master_unidade))
              and ($1::uuid is null or i.tabela_preco_id = $1)
              and (i.filial_id is null or i.filial_id = $2)
            order by (i.filial_id = $2) desc, i.updated_at desc
            limit 1
         ) tpi_cm on true
         left join lateral (
           select sum(es.quantidade_disponivel) as saldo
             from catalogo.estoque_saldo es
             join catalogo.deposito d on d.id = es.deposito_id and d.deleted_at is null
            where es.produto_id = p.id and es.deleted_at is null and d.filial_id = $2
         ) est on true
        where p.deleted_at is null and p.id = any($3::uuid[])`,
      [cliente.tabela_preco_id, cliente.filial_id, [...productIds]],
    );
    return r.rows.map((row) => ({
      product_id: row.product_id,
      sku: row.sku,
      nome: row.nome,
      aplicacao: row.aplicacao,
      unidade_base: row.unidade_base,
      caixa_master_unidade: row.caixa_master_unidade,
      caixa_master_fator: row.caixa_master_fator !== null ? Number(row.caixa_master_fator) : null,
      preco_unitario_cents: Number(row.preco_unitario_cents),
      preco_caixa_master_cents: row.preco_caixa_master_cents !== null ? Number(row.preco_caixa_master_cents) : null,
      estoque_disponivel_base: row.estoque_disponivel_base !== null ? Number(row.estoque_disponivel_base) : null,
    }));
  },

  async buscarPagamentoPadrao(db) {
    const f = await db.query<{ id: string; nome: string }>(
      `select id, nome from vendedor.forma_pagamento where deleted_at is null and ativo = true order by nome limit 1`,
    );
    const forma = f.rows[0] ?? null;
    if (!forma) {
      return {
        forma_pagamento_id: null,
        forma_pagamento_nome: null,
        prazo_pagamento_id: null,
        prazo_pagamento_nome: null,
      };
    }
    const p = await db.query<{ id: string; nome: string }>(
      `select id, nome from vendedor.prazo_pagamento where forma_pagamento_id = $1 and deleted_at is null and ativo = true order by nome limit 1`,
      [forma.id],
    );
    return {
      forma_pagamento_id: forma.id,
      forma_pagamento_nome: forma.nome,
      prazo_pagamento_id: p.rows[0]?.id ?? null,
      prazo_pagamento_nome: p.rows[0]?.nome ?? null,
    };
  },
};
