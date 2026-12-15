/**
 * As 5 ferramentas determinísticas fechadas do Assistente IA (`RN-IA-08`, `RN-IA-09`, `RN-IA-13`, `RN-CORE-18`,
 * `RN-VEN-15`, `RN-VEN-24`, `RN-VEN-25`, `RN-VEN-42`):
 *   1. `buscar_clientes_carteira`
 *   2. `ler_historico_compras_cliente`
 *   3. `buscar_produtos_catalogo` (PROIBIDO retornar custo, margem ou markup — RN-CORE-18)
 *   4. `sugerir_cross_sell_e_mix`
 *   5. `montar_rascunho_orcamento` (zero aritmética do LLM; tudo em centavos inteiros + Caixa Master RN-VEN-15 + Alertas RN-VEN-42)
 *
 * Mais consultas determinísticas de suporte para `sugerir-itens-ia` e `gerar-ia`:
 *   - `buscarClientePorIdCarteira` (busca exata sob carteira com perfil, endereço, pagamento e crédito real)
 *   - `resolverPagamentoParaCliente` (`RN-VEN-24/25`, usando `descricao`, `valor_minimo_cents` e `percentual_ajuste`)
 *   - `sugerir_mix_perfil_regiao` (100% anônimo LGPD, ZERO custo/margem, cascata bairro+cidade >=3 → cidade → uf/filial, 180d)
 *
 * Toda leitura acontece no servidor sob RLS (`comTenant`) e escopo de carteira do usuário autenticado.
 */
import { ESCALA_QUANTIDADE, quantidadeValida, somarQuantidades } from '@macuxi/comum/quantidade';
import { buscarPecasOrcamento, confirmarSugestoesOrcamento } from '@macuxi/catalogo/api';
import { precoOrcamentoIa, type TabelaOrcamentoIa } from '@macuxi/vendedor/api';
import type {
  AlertaRascunhoIa,
  ClienteBanco,
  FonteMixSugestaoIa,
  ItemRascunhoIa,
  RascunhoOrcamentoIaResposta,
} from '@macuxi/platform-sdk';
import { ErroHttp } from '../erros';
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
  readonly bairro?: string | null;
  readonly cidade?: string | null;
  readonly uf?: string | null;
  readonly porte?: string | null;
  readonly canal?: string | null;
  readonly segmento?: string | null;
  readonly formas_pagamento?: readonly string[] | null;
  readonly prazo_medio_max_dias?: number | null;
}

export interface ProdutoCatalogoIa extends TabelaOrcamentoIa {
  readonly product_id: string;
  readonly sku: string;
  readonly nome: string;
  readonly aplicacao: string | null;
  /** Somente interno para comparar as quantidades totais. Não sai na resposta nem vai ao provedor. */
  readonly saldo_interno?: number | null;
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

export interface PagamentoResolvidoIa {
  readonly forma_pagamento_id: string | null;
  readonly forma_pagamento_codigo: string | null;
  readonly forma_pagamento_nome: string | null;
  readonly prazo_pagamento_id: string | null;
  readonly prazo_pagamento_codigo: string | null;
  readonly prazo_pagamento_nome: string | null;
  readonly prazo_valor_minimo_cents: number;
  readonly prazo_percentual_ajuste: number;
  readonly prazo_medio_dias: number | null;
}

export interface CandidatoMixSugestaoIa extends ProdutoCatalogoIa {
  readonly origem_candidato: 'historico_cliente' | 'perfil_regiao' | 'catalogo_filial';
  readonly frequencia_pedidos: number;
  readonly quantidade_media_sugerida: number;
  readonly clientes_distintos_anonimos: number;
  readonly motivo_anonimo: string;
}

export interface ResultadoMixPerfilRegiaoIa {
  readonly fonte_mix: FonteMixSugestaoIa;
  readonly escopo_geografico_usado: 'bairro_cidade' | 'cidade' | 'uf_filial' | 'catalogo_filial';
  readonly clientes_no_perfil: number;
  readonly ticket_medio_historico_cliente_cents: number;
  readonly ticket_medio_perfil_regiao_cents: number;
  readonly candidatos_historico_cliente: readonly CandidatoMixSugestaoIa[];
  readonly candidatos_perfil_regiao: readonly CandidatoMixSugestaoIa[];
  readonly candidatos_catalogo_filial: readonly CandidatoMixSugestaoIa[];
}

export interface FonteDadosFerramentasIa {
  buscarClientesCarteira(
    db: ClienteBanco,
    carteira: 'tenant' | ReadonlySet<string>,
    termo: string | undefined,
    limite: number,
  ): Promise<ClienteCarteiraIa[]>;
  buscarClientePorIdCarteira?(
    db: ClienteBanco,
    carteira: 'tenant' | ReadonlySet<string>,
    clienteId: string,
  ): Promise<ClienteCarteiraIa | null>;
  lerHistoricoComprasCliente(
    db: ClienteBanco,
    clienteId: string,
    ultimosPedidos: number,
  ): Promise<HistoricoCompraIa>;
  buscarProdutosCatalogo: typeof buscarPecasOrcamento;
  confirmarSugestoes: typeof confirmarSugestoesOrcamento;
  sugerirCrossSellEMix(
    db: ClienteBanco,
    cliente: ClienteCarteiraIa,
    modo: 'cross_sell_ultima_compra' | 'mix_valor_alvo' | 'complementar_itens',
    productIdsBase: readonly string[],
    valorAlvoCents?: number,
  ): Promise<ProdutoCatalogoIa[]>;
  sugerirMixPerfilRegiao?(
    db: ClienteBanco,
    cliente: ClienteCarteiraIa,
    excluirProductIds: readonly string[],
    limite: number,
  ): Promise<ResultadoMixPerfilRegiaoIa>;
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
  resolverPagamentoParaCliente?(
    db: ClienteBanco,
    cliente: Pick<ClienteCarteiraIa, 'formas_pagamento' | 'prazo_medio_max_dias'>,
    opcoes?: {
      forma_pagamento_id?: string | null;
      prazo_pagamento_id?: string | null;
      exigirForma?: boolean;
    },
  ): Promise<PagamentoResolvidoIa>;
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
    descricao: 'Pesquisa a lista uma vez no catálogo da carteira, com aplicação, preço e saldo da filial. Só confirmada pode entrar no orçamento.',
    parametrosSchema: {
      type: 'object',
      required: ['cliente_id', 'pecas'],
      properties: {
        cliente_id: { type: 'string', format: 'uuid' },
        pecas: {
          type: 'array', minItems: 1, maxItems: 20,
          items: {
            type: 'object', required: ['consulta', 'quantidade'],
            properties: {
              consulta: { type: 'string', description: 'Nome, posição e medidas da peça ou o código literal quando não houver descrição.' },
              codigo: { type: 'string', description: 'Somente código escrito pelo vendedor, inclusive zeros iniciais.' },
              tipo_codigo: { type: 'string', enum: ['sku', 'ean', 'erp', 'referencia'] },
              marca_referencia: { type: 'string', description: 'Marca anotada ao lado da referência cruzada.' },
              quantidade: { type: 'number', minimum: 1 / ESCALA_QUANTIDADE },
              unidade: { type: 'string', description: 'Sigla, só se solicitada, por exemplo CX.' },
              marca: { type: 'string', description: 'Somente se a marca for obrigatória.' },
              preferidas: { type: 'array', items: { type: 'string' } },
              veiculo: {
                type: 'object', required: ['modelo'],
                properties: {
                  modelo: { type: 'string' }, ano: { type: 'integer' }, montadora: { type: 'string' },
                  motor: { type: 'string' }, versao: { type: 'string' },
                },
              },
              equivalentes: { type: 'boolean' }, complementares: { type: 'boolean' },
              comparar_precos: { type: 'boolean' }, somente_com_estoque: { type: 'boolean' },
            },
          },
        },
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
              quantidade: { type: 'number', minimum: 1 / ESCALA_QUANTIDADE },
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
    prazo_percentual_ajuste?: number;
    prazo_valor_minimo_cents?: number;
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
  const naoEncontrados = [...new Set(entrada.naoEncontrados ?? [])].map((s) => s.slice(0, 120));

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

  const semEstoque = new Set<string>();

  for (const sol of entrada.itensSolicitados) {
    const prod = entrada.produtosPorId.get(sol.product_id);
    if (!prod) continue;
    const qtd = sol.quantidade;
    const unidadePedida = sol.unidade.trim().toUpperCase();
    if (!quantidadeValida(qtd) || qtd < 1 / ESCALA_QUANTIDADE || qtd > 1_000_000 || !/^[A-Z0-9]{1,10}$/.test(unidadePedida)) {
      naoEncontrados.push(`${prod.sku} — Confira a quantidade e a unidade.`.slice(0, 120));
      continue;
    }
    const calculo = precoOrcamentoIa(prod, unidadePedida, qtd, entrada.pagamento.prazo_percentual_ajuste);
    if (!calculo) {
      naoEncontrados.push(`${prod.sku} — Confira a embalagem, o preço e a quantidade.`.slice(0, 120));
      continue;
    }
    const { fator, quantidadeBase, precoEmbalagemCents, subtotalCents } = calculo;
    const unidadeFinal = unidadePedida;
    const embalagemRotulo = fator > 1 ? `${unidadeFinal} c/ ${fator} (Caixa Master)` : unidadeFinal;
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
      preco_unitario_cents: prod.preco_unitario_cents,
      preco_embalagem_cents: precoEmbalagemCents,
      subtotal_cents: subtotalCents,
      estoque_disponivel_base: prod.estoque_disponivel_base,
      estoque_suficiente: true,
      justificativa_curta: (sol.justificativa_curta?.trim() || 'Item compatível na tabela do cliente').slice(0, 160),
    });
  }

  const totais = new Map<string, number>();
  for (const item of itens) {
    totais.set(item.product_id, somarQuantidades(totais.get(item.product_id) ?? 0, item.quantidade_base));
  }
  for (const item of itens) {
    const prod = entrada.produtosPorId.get(item.product_id)!;
    const saldo = prod.saldo_interno ?? prod.estoque_disponivel_base;
    item.estoque_suficiente = saldo == null || saldo >= totais.get(item.product_id)!;
    if (!item.estoque_suficiente) semEstoque.add(item.sku);
  }
  if (semEstoque.size) {
    const codigos = [...semEstoque].join(', ');
    alertas.push({
      tipo: 'estoque',
      severidade: 'aviso',
      mensagem: `Quantidade acima do estoque da filial — ${codigos.length > 190 ? codigos.slice(0, 189) + '…' : codigos}.`,
    });
  }

  const subtotalTabelaCents = itens.reduce((acc, it) => acc + it.subtotal_cents, 0);
  if (!Number.isSafeInteger(subtotalTabelaCents)) throw new ErroHttp(422, 'TOTAL_EXCEDIDO', 'Confira as quantidades e os valores do orçamento.');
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
    minimo_prazo_cents: entrada.pagamento.prazo_valor_minimo_cents ?? 0,
    alertas,
    nao_encontrados: naoEncontrados,
    cota_usuario: entrada.cotaUsuario,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Implementação SQL real sob RLS (`comTenant`) — ZERO custo/margem (`RN-CORE-18`)
// ---------------------------------------------------------------------------------------------------------------------

interface LinhaClienteCarteiraSql {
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
  bairro: string | null;
  cidade: string | null;
  uf: string | null;
  porte: string | null;
  canal: string | null;
  segmento: string | null;
  formas_pagamento: string[] | null;
  prazo_medio_max_dias: number | null;
}

interface LinhaProdutoCatalogoSql {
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
}

/** Projeção única de cliente na carteira usando as colunas reais de `core.cliente`, `core.cliente_financeiro` e `core.titulo`. */
const SQL_SELECT_CLIENTE_CARTEIRA = `
  select c.id,
         coalesce(c.codigo_fdv, c.external_id, left(c.id::text, 8)) as codigo,
         coalesce(nullif(btrim(c.nome_fantasia), ''), c.razao_social) as nome,
         venda.id as filial_id,
         tp.id as tabela_preco_id,
         coalesce(tp.nome, 'Tabela padrão') as tabela_preco_nome,
         coalesce(cf.bloqueado, false) as bloqueado,
         (c.cadastro_incompleto or c.documento is null or btrim(c.documento) = '') as cadastro_incompleto,
         case
           when cf.id is null then null
           else (
             coalesce(cf.credito_disponivel_cents, cf.limite_cents - cf.saldo_aberto_cents)
             + greatest(0::bigint, coalesce(cf.credito_devolucao_cents, 0))
           )::text
         end as limite_disponivel_cents,
         exists (
           select 1
             from core.titulo t
            where t.cliente_id = c.id
              and t.deleted_at is null
              and t.situacao = 'aberto'
              and t.saldo_cents > 0
              and t.vencimento < current_date
         ) as inadimplente,
         c.bairro,
         c.cidade,
         c.uf,
         c.porte,
         c.canal,
         c.segmento,
         c.formas_pagamento,
         c.prazo_medio_max_dias
    from core.cliente c
    join lateral (
      select f.id from core.filial f
       where f.deleted_at is null and f.ativo and (f.id = c.filial_id or f.padrao)
       order by (f.id = c.filial_id) desc nulls last, f.id
       limit 1
    ) venda on true
    left join core.cliente_financeiro cf on cf.cliente_id = c.id and cf.deleted_at is null
    left join lateral (
      select t.id, t.nome
        from catalogo.cliente_tabela_preco ct
        join catalogo.tabela_preco t on t.id = ct.tabela_preco_id and t.deleted_at is null and t.ativo
       where ct.cliente_id = c.id and ct.deleted_at is null
       order by ct.updated_at desc
       limit 1
    ) tp on true
`;

/** Joins oficiais de preço (tabela do cliente $1, filial $2), conteúdo (`catalogo.produto_conteudo.aplicacoes`) e estoque (`catalogo.estoque_saldo.quantidade`). ZERO custo/margem (`RN-CORE-18`). */
const SQL_JOINS_PRODUTO_CATALOGO = `
  cross join (
    select case when exists (
      select 1 from catalogo.tabela_preco_item item
       where item.tabela_preco_id = $1::uuid and item.filial_id = $2::uuid and item.deleted_at is null
    ) then $2::uuid else (
      select id from core.filial where padrao and ativo and deleted_at is null
    ) end as filial_id
  ) filial_preco
  left join catalogo.produto_conteudo pc
    on pc.produto_id = p.id and pc.deleted_at is null
  join lateral (
    select i.preco_cents
      from catalogo.tabela_preco_item i
     where i.produto_id = p.id
       and i.deleted_at is null
       and i.tabela_preco_id = $1::uuid
       and (i.filial_id is null or i.filial_id = filial_preco.filial_id)
       and (i.vigencia_inicio is null or i.vigencia_inicio <= now())
       and (i.vigencia_fim is null or i.vigencia_fim > now())
       and coalesce(upper(nullif(btrim(i.unidade), '')), 'UN') in (coalesce(upper(nullif(btrim(p.unidade), '')), 'UN'), 'UN')
     order by (upper(btrim(i.unidade)) = coalesce(upper(nullif(btrim(p.unidade), '')), 'UN')) desc nulls last,
              (i.filial_id = filial_preco.filial_id) desc nulls last,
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
       and i.tabela_preco_id = $1::uuid
       and (i.filial_id is null or i.filial_id = filial_preco.filial_id)
       and (i.vigencia_inicio is null or i.vigencia_inicio <= now())
       and (i.vigencia_fim is null or i.vigencia_fim > now())
     order by (i.filial_id = filial_preco.filial_id) desc nulls last, i.updated_at desc
     limit 1
  ) tpi_cm on true
  left join lateral (
    select sum(es.quantidade) as saldo
      from catalogo.estoque_saldo es
      join catalogo.deposito d on d.id = es.deposito_id and d.ativo and d.deleted_at is null
     where es.produto_id = p.id and es.deleted_at is null and (d.filial_id = $2::uuid or not exists (
       select 1 from catalogo.deposito where ativo and deleted_at is null and filial_id is not null
     ))
  ) est on true
`;

function mapearClienteCarteira(row: LinhaClienteCarteiraSql): ClienteCarteiraIa {
  return {
    id: row.id,
    codigo: row.codigo,
    nome: row.nome,
    filial_id: row.filial_id,
    tabela_preco_id: row.tabela_preco_id,
    tabela_preco_nome: row.tabela_preco_nome,
    bloqueado: row.bloqueado,
    cadastro_incompleto: row.cadastro_incompleto,
    limite_disponivel_cents: row.limite_disponivel_cents !== null ? Number(row.limite_disponivel_cents) : null,
    inadimplente: row.inadimplente,
    bairro: row.bairro,
    cidade: row.cidade,
    uf: row.uf,
    porte: row.porte,
    canal: row.canal,
    segmento: row.segmento,
    formas_pagamento: row.formas_pagamento,
    prazo_medio_max_dias: row.prazo_medio_max_dias,
  };
}

function mapearProdutoCatalogo(row: LinhaProdutoCatalogoSql): ProdutoCatalogoIa {
  return {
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
  };
}

/** Busca exata de cliente por `cliente_id` respeitando o escopo de carteira do usuário. */
export async function buscarClientePorIdCarteira(
  db: ClienteBanco,
  carteira: 'tenant' | ReadonlySet<string>,
  clienteId: string,
): Promise<ClienteCarteiraIa | null> {
  if (carteira !== 'tenant' && !carteira.has(clienteId)) return null;
  const r = await db.query<LinhaClienteCarteiraSql>(
    `${SQL_SELECT_CLIENTE_CARTEIRA}
      where c.deleted_at is null
        and c.ativo = true
        and c.id = $1
      limit 1`,
    [clienteId],
  );
  return r.rows[0] ? mapearClienteCarteira(r.rows[0]) : null;
}

interface LinhaFormaSql {
  id: string;
  codigo: string;
  nome: string;
  ordem: number;
}

interface LinhaPrazoSql {
  id: string;
  forma_pagamento_id: string;
  codigo: string;
  descricao: string;
  prazo_medio_dias: number;
  valor_minimo_cents: string;
  percentual_ajuste: string;
  ordem: number;
}

const PAGAMENTO_VAZIO: PagamentoResolvidoIa = {
  forma_pagamento_id: null,
  forma_pagamento_codigo: null,
  forma_pagamento_nome: null,
  prazo_pagamento_id: null,
  prazo_pagamento_codigo: null,
  prazo_pagamento_nome: null,
  prazo_valor_minimo_cents: 0,
  prazo_percentual_ajuste: 0,
  prazo_medio_dias: null,
};

function prazoCabeNoCliente(prazo: LinhaPrazoSql, tetoDias: number | null | undefined): boolean {
  return tetoDias === null || tetoDias === undefined || prazo.prazo_medio_dias <= tetoDias;
}

function formaAceitaPeloCliente(forma: LinhaFormaSql, formasCliente: readonly string[] | null | undefined): boolean {
  return !formasCliente || formasCliente.length === 0 || formasCliente.includes(forma.codigo);
}

function montarPagamentoResolvido(forma: LinhaFormaSql | null, prazo: LinhaPrazoSql | null): PagamentoResolvidoIa {
  if (!forma) return PAGAMENTO_VAZIO;
  return {
    forma_pagamento_id: forma.id,
    forma_pagamento_codigo: forma.codigo,
    forma_pagamento_nome: forma.nome,
    prazo_pagamento_id: prazo?.id ?? null,
    prazo_pagamento_codigo: prazo?.codigo ?? null,
    prazo_pagamento_nome: prazo?.descricao ?? null,
    prazo_valor_minimo_cents: prazo ? Math.max(0, Math.round(Number(prazo.valor_minimo_cents) || 0)) : 0,
    prazo_percentual_ajuste: prazo ? Number(prazo.percentual_ajuste) || 0 : 0,
    prazo_medio_dias: prazo ? prazo.prazo_medio_dias : null,
  };
}

/**
 * Valida e resolve forma + prazo de pagamento para o cliente segundo `RN-VEN-24` e `RN-VEN-25`
 * (usando colunas reais `descricao`, `valor_minimo_cents` e `percentual_ajuste` de `vendedor.prazo_pagamento`).
 */
export async function resolverPagamentoParaCliente(
  db: ClienteBanco,
  cliente: Pick<ClienteCarteiraIa, 'formas_pagamento' | 'prazo_medio_max_dias'>,
  opcoes?: {
    forma_pagamento_id?: string | null;
    prazo_pagamento_id?: string | null;
    exigirForma?: boolean;
  },
): Promise<PagamentoResolvidoIa> {
  const formaIdInformada = opcoes?.forma_pagamento_id ?? null;
  const prazoIdInformado = opcoes?.prazo_pagamento_id ?? null;

  const formasRes = await db.query<LinhaFormaSql>(
    `select id, codigo, nome, ordem
       from vendedor.forma_pagamento
      where deleted_at is null and ativo = true
      order by ordem, codigo`,
  );
  const prazosRes = await db.query<LinhaPrazoSql>(
    `select id, forma_pagamento_id, codigo, descricao, prazo_medio_dias,
            coalesce(valor_minimo_cents, 0)::text as valor_minimo_cents,
            coalesce(percentual_ajuste, 0)::text as percentual_ajuste,
            ordem
       from vendedor.prazo_pagamento
      where deleted_at is null and ativo = true
      order by ordem, codigo`,
  );

  const formas = formasRes.rows;
  const prazos = prazosRes.rows;

  if (formaIdInformada) {
    const forma = formas.find((f) => f.id === formaIdInformada);
    if (!forma) {
      throw new ErroHttp(422, 'RN-VEN-24', 'Forma de pagamento indisponível. Escolha outra forma na lista.');
    }
    if (!formaAceitaPeloCliente(forma, cliente.formas_pagamento)) {
      throw new ErroHttp(422, 'RN-VEN-25', 'Este cliente não aceita esta forma de pagamento. Escolha outra forma.');
    }

    if (prazoIdInformado) {
      const prazo = prazos.find((pr) => pr.id === prazoIdInformado && pr.forma_pagamento_id === forma.id);
      if (!prazo) {
        throw new ErroHttp(422, 'RN-VEN-24', 'Prazo indisponível para esta forma. Escolha outro prazo na lista.');
      }
      if (!prazoCabeNoCliente(prazo, cliente.prazo_medio_max_dias)) {
        throw new ErroHttp(422, 'RN-VEN-25', 'Este prazo passa do prazo médio do cliente. Escolha um prazo menor.');
      }
      return montarPagamentoResolvido(forma, prazo);
    }

    const prazoPadraoDaForma =
      prazos.find((pr) => pr.forma_pagamento_id === forma.id && prazoCabeNoCliente(pr, cliente.prazo_medio_max_dias)) ?? null;
    return montarPagamentoResolvido(forma, prazoPadraoDaForma);
  }

  if (prazoIdInformado) {
    const prazo = prazos.find((pr) => pr.id === prazoIdInformado);
    if (!prazo) {
      throw new ErroHttp(422, 'RN-VEN-24', 'Prazo indisponível. Escolha outro prazo na lista.');
    }
    const forma = formas.find((f) => f.id === prazo.forma_pagamento_id);
    if (!forma) {
      throw new ErroHttp(422, 'RN-VEN-24', 'Forma de pagamento indisponível. Escolha outra forma na lista.');
    }
    if (!formaAceitaPeloCliente(forma, cliente.formas_pagamento)) {
      throw new ErroHttp(422, 'RN-VEN-25', 'Este cliente não aceita esta forma de pagamento. Escolha outra forma.');
    }
    if (!prazoCabeNoCliente(prazo, cliente.prazo_medio_max_dias)) {
      throw new ErroHttp(422, 'RN-VEN-25', 'Este prazo passa do prazo médio do cliente. Escolha um prazo menor.');
    }
    return montarPagamentoResolvido(forma, prazo);
  }

  if (opcoes?.exigirForma) {
    throw new ErroHttp(422, 'RN-VEN-24', 'Informe a forma de pagamento.');
  }

  // Fallback padrão respeitando RN-VEN-24 e RN-VEN-25 do cliente
  const formasPermitidas = formas.filter((f) => formaAceitaPeloCliente(f, cliente.formas_pagamento));
  for (const forma of formasPermitidas) {
    const prazo = prazos.find((pr) => pr.forma_pagamento_id === forma.id && prazoCabeNoCliente(pr, cliente.prazo_medio_max_dias));
    if (prazo) return montarPagamentoResolvido(forma, prazo);
  }
  return montarPagamentoResolvido(formasPermitidas[0] ?? null, null);
}

interface LinhaCandidatoMixSql extends LinhaProdutoCatalogoSql {
  frequencia_pedidos: string;
  quantidade_media: string;
  clientes_distintos: string;
}

const MIN_CLIENTES_ANONIMATO_BAIRRO = 3;

function normalizarTextoOpcional(valor: string | null | undefined): string | null {
  const limpo = valor?.trim();
  return limpo ? limpo : null;
}

/**
 * Busca 100% anônima LGPD de candidatos para sugestão inteligente de itens (`RN-IA-13`, `RN-CORE-18`):
 * - Histórico do próprio cliente (últimos 180 dias, pedidos aprovados, enviados, integrados ou faturados);
 * - Cascata geográfica anônima sobre outros clientes (`c.id <> cliente.id`, últimos 180 dias, pedidos aprovados, enviados, integrados ou faturados):
 *     1º bairro + cidade com >= 3 clientes distintos (k-anonimato LGPD)
 *     2º cidade
 *     3º uf / filial
 * - Catálogo ativo com preço na tabela do cliente atual e estoque na filial do cliente atual;
 * - ZERO dado pessoal de outros clientes (somente agregados) e ZERO custo/margem (`RN-CORE-18`).
 */
export async function sugerir_mix_perfil_regiao(
  db: ClienteBanco,
  cliente: ClienteCarteiraIa,
  excluirProductIds: readonly string[],
  limite: number,
): Promise<ResultadoMixPerfilRegiaoIa> {
  const lim = Math.min(30, Math.max(5, Math.trunc(limite || 20)));
  const excluidos = excluirProductIds.length > 0 ? [...new Set(excluirProductIds)] : null;
  const bairro = normalizarTextoOpcional(cliente.bairro);
  const cidade = normalizarTextoOpcional(cliente.cidade);
  const uf = normalizarTextoOpcional(cliente.uf)?.toUpperCase() ?? null;
  const segmento = normalizarTextoOpcional(cliente.segmento);
  const canal = normalizarTextoOpcional(cliente.canal);
  const porte = normalizarTextoOpcional(cliente.porte)?.toUpperCase() ?? null;

  // 1) Histórico do próprio cliente (180 dias, somente compras efetivas)
  const ticketClienteRes = await db.query<{ ticket_medio_cents: string | null }>(
    `select round(avg(p.total_cents))::text as ticket_medio_cents
       from vendedor.pedido p
      where p.cliente_id = $1
        and p.deleted_at is null
        and p.status in ('approved', 'sent_to_erp', 'integrated', 'invoiced_partial', 'invoiced')
        and p.created_at >= now() - interval '180 days'`,
    [cliente.id],
  );
  const histItensRes = await db.query<LinhaCandidatoMixSql>(
    `with agg as (
       select pi.produto_id,
              count(distinct p.id) as frequencia_pedidos,
              greatest(1, round(avg(pi.quantidade)))::numeric as quantidade_media,
              1 as clientes_distintos
         from vendedor.pedido_item pi
         join vendedor.pedido p on p.id = pi.pedido_id and p.deleted_at is null
        where p.cliente_id = $3
          and pi.deleted_at is null
          and p.status in ('approved', 'sent_to_erp', 'integrated', 'invoiced_partial', 'invoiced')
          and p.created_at >= now() - interval '180 days'
          and ($4::uuid[] is null or pi.produto_id <> all($4::uuid[]))
        group by pi.produto_id
     )
     select p.id as product_id,
            p.sku,
            p.nome,
            pc.aplicacoes as aplicacao,
            coalesce(upper(nullif(btrim(p.unidade), '')), 'UN') as unidade_base,
            p.caixa_master_unidade,
            p.caixa_master_quantidade::text as caixa_master_fator,
            tpi.preco_cents::text as preco_unitario_cents,
            tpi_cm.preco_cents::text as preco_caixa_master_cents,
            est.saldo::text as estoque_disponivel_base,
            agg.frequencia_pedidos::text as frequencia_pedidos,
            agg.quantidade_media::text as quantidade_media,
            agg.clientes_distintos::text as clientes_distintos
       from agg
       join core.produto p on p.id = agg.produto_id and p.deleted_at is null and p.ativo = true
       ${SQL_JOINS_PRODUTO_CATALOGO}
      where (est.saldo is null or est.saldo > 0)
      order by (coalesce(est.saldo, 0) > 0) desc, agg.frequencia_pedidos desc, agg.quantidade_media desc, p.nome
      limit $5`,
    [cliente.tabela_preco_id, cliente.filial_id, cliente.id, excluidos, lim],
  );

  const ticketMedioHistoricoClienteCents = Math.max(0, Math.round(Number(ticketClienteRes.rows[0]?.ticket_medio_cents ?? 0)));
  const candidatosHistoricoCliente: CandidatoMixSugestaoIa[] = histItensRes.rows.map((row) => ({
    ...mapearProdutoCatalogo(row),
    origem_candidato: 'historico_cliente',
    frequencia_pedidos: Number(row.frequencia_pedidos),
    quantidade_media_sugerida: Math.max(1, Number(row.quantidade_media)),
    clientes_distintos_anonimos: 1,
    motivo_anonimo: 'Item recorrente no histórico de compras do cliente',
  }));

  // 2) Cascata geográfica 100% anônima (1º bairro+cidade >= 3 clientes → 2º cidade → 3º uf/filial)
  type NivelGeo = {
    escopo: 'bairro_cidade' | 'cidade' | 'uf_filial';
    fonte: FonteMixSugestaoIa;
    minClientes: number;
    motivo: string;
    clausulaGeo: string;
    parametrosGeo: unknown[];
  };

  const niveis: NivelGeo[] = [];
  if (bairro && cidade) {
    niveis.push({
      escopo: 'bairro_cidade',
      fonte: 'perfil_bairro_cidade',
      minClientes: MIN_CLIENTES_ANONIMATO_BAIRRO,
      motivo: 'Alto giro em clientes do mesmo perfil no bairro e cidade',
      clausulaGeo: `lower(btrim(coalesce(c.bairro, ''))) = lower(btrim($4))
                and lower(btrim(coalesce(c.cidade, ''))) = lower(btrim($5))
                and ($6::text is null or upper(btrim(coalesce(c.uf, ''))) = upper(btrim($6)))`,
      parametrosGeo: [bairro, cidade, uf],
    });
  }
  if (cidade) {
    niveis.push({
      escopo: 'cidade',
      fonte: 'perfil_cidade',
      minClientes: 1,
      motivo: 'Alto giro em clientes do mesmo perfil na cidade',
      clausulaGeo: `lower(btrim(coalesce(c.cidade, ''))) = lower(btrim($4))
                and ($5::text is null or upper(btrim(coalesce(c.uf, ''))) = upper(btrim($5)))`,
      parametrosGeo: [cidade, uf],
    });
  }
  niveis.push({
    escopo: 'uf_filial',
    fonte: 'perfil_uf_filial',
    minClientes: 1,
    motivo: 'Alto giro em clientes do mesmo perfil na região',
    clausulaGeo: `(($4::text is not null and upper(btrim(coalesce(c.uf, ''))) = upper(btrim($4))) or c.filial_id = $5)`,
    parametrosGeo: [uf, cliente.filial_id],
  });

  let escopoGeograficoUsado: 'bairro_cidade' | 'cidade' | 'uf_filial' | 'catalogo_filial' = 'catalogo_filial';
  let fonteRegional: FonteMixSugestaoIa = 'catalogo_filial';
  let clientesNoPerfil = 0;
  let ticketMedioPerfilRegiaoCents = 0;
  let candidatosPerfilRegiao: CandidatoMixSugestaoIa[] = [];

  for (const nivel of niveis) {
    // 2a) Conta clientes distintos anônimos e ticket médio da coorte geográfica (180 dias, somente compras efetivas)
    const baseOffset = 4;
    const clausulaContagem = nivel.clausulaGeo.replace(/\$(\d+)/g, (_, idx) => `$${Number(idx) - 2}`);
    const contagemRes = await db.query<{ clientes_distintos: string; ticket_medio_cents: string | null }>(
      `select count(distinct p.cliente_id)::text as clientes_distintos,
              round(avg(p.total_cents))::text as ticket_medio_cents
         from vendedor.pedido p
         join core.cliente c on c.id = p.cliente_id and c.deleted_at is null and c.ativo = true
        where p.cliente_id <> $1
          and p.deleted_at is null
          and p.status in ('approved', 'sent_to_erp', 'integrated', 'invoiced_partial', 'invoiced')
          and p.created_at >= now() - interval '180 days'
          and ${clausulaContagem}`,
      [cliente.id, ...nivel.parametrosGeo],
    );

    const qtdClientes = Number(contagemRes.rows[0]?.clientes_distintos ?? 0);
    if (qtdClientes < nivel.minClientes) continue;

    // 2b) Produtos agregados anonimamente na coorte, com preço na tabela do cliente atual ($1) e estoque na filial ($2)
    const idxOffset = baseOffset + nivel.parametrosGeo.length;
    const idxExcluidos = idxOffset;
    const idxSegmento = idxOffset + 1;
    const idxCanal = idxOffset + 2;
    const idxPorte = idxOffset + 3;
    const idxLimite = idxOffset + 4;

    const itensGeoRes = await db.query<LinhaCandidatoMixSql>(
      `with agg as (
         select pi.produto_id,
                count(distinct p.id) as frequencia_pedidos,
                greatest(1, round(avg(pi.quantidade)))::numeric as quantidade_media,
                count(distinct p.cliente_id) as clientes_distintos,
                sum(
                  1
                  + case when $${idxSegmento}::text is not null and lower(btrim(coalesce(c.segmento, ''))) = lower(btrim($${idxSegmento})) then 2 else 0 end
                  + case when $${idxCanal}::text is not null and lower(btrim(coalesce(c.canal, ''))) = lower(btrim($${idxCanal})) then 1 else 0 end
                  + case when $${idxPorte}::text is not null and upper(btrim(coalesce(c.porte, ''))) = upper(btrim($${idxPorte})) then 1 else 0 end
                ) as score_afinidade
           from vendedor.pedido_item pi
           join vendedor.pedido p on p.id = pi.pedido_id and p.deleted_at is null
           join core.cliente c on c.id = p.cliente_id and c.deleted_at is null and c.ativo = true
          where p.cliente_id <> $3
            and pi.deleted_at is null
            and p.status in ('approved', 'sent_to_erp', 'integrated', 'invoiced_partial', 'invoiced')
            and p.created_at >= now() - interval '180 days'
            and ${nivel.clausulaGeo}
            and ($${idxExcluidos}::uuid[] is null or pi.produto_id <> all($${idxExcluidos}::uuid[]))
          group by pi.produto_id
       )
       select p.id as product_id,
              p.sku,
              p.nome,
              pc.aplicacoes as aplicacao,
              coalesce(upper(nullif(btrim(p.unidade), '')), 'UN') as unidade_base,
              p.caixa_master_unidade,
              p.caixa_master_quantidade::text as caixa_master_fator,
              tpi.preco_cents::text as preco_unitario_cents,
              tpi_cm.preco_cents::text as preco_caixa_master_cents,
              est.saldo::text as estoque_disponivel_base,
              agg.frequencia_pedidos::text as frequencia_pedidos,
              agg.quantidade_media::text as quantidade_media,
              agg.clientes_distintos::text as clientes_distintos
         from agg
         join core.produto p on p.id = agg.produto_id and p.deleted_at is null and p.ativo = true
         ${SQL_JOINS_PRODUTO_CATALOGO}
        where (est.saldo is null or est.saldo > 0)
        order by (coalesce(est.saldo, 0) > 0) desc, agg.score_afinidade desc, agg.clientes_distintos desc, agg.frequencia_pedidos desc, p.nome
        limit $${idxLimite}`,
      [
        cliente.tabela_preco_id,
        cliente.filial_id,
        cliente.id,
        ...nivel.parametrosGeo,
        excluidos,
        segmento,
        canal,
        porte,
        lim,
      ],
    );

    const ticketNivel = Math.max(0, Math.round(Number(contagemRes.rows[0]?.ticket_medio_cents ?? 0)));
    if (ticketMedioPerfilRegiaoCents === 0 && ticketNivel > 0) {
      ticketMedioPerfilRegiaoCents = ticketNivel;
    }

    if (itensGeoRes.rows.length > 0) {
      escopoGeograficoUsado = nivel.escopo;
      fonteRegional = nivel.fonte;
      clientesNoPerfil = qtdClientes;
      ticketMedioPerfilRegiaoCents = ticketNivel;
      candidatosPerfilRegiao = itensGeoRes.rows.map((row) => ({
        ...mapearProdutoCatalogo(row),
        origem_candidato: 'perfil_regiao',
        frequencia_pedidos: Number(row.frequencia_pedidos),
        quantidade_media_sugerida: Math.max(1, Number(row.quantidade_media)),
        clientes_distintos_anonimos: Number(row.clientes_distintos),
        motivo_anonimo: nivel.motivo,
      }));
      break;
    }
  }

  // 3) Reserva do catálogo ativo com preço na tabela do cliente e estoque na filial
  const catalogoRes = await db.query<LinhaProdutoCatalogoSql>(
    `select p.id as product_id,
            p.sku,
            p.nome,
            pc.aplicacoes as aplicacao,
            coalesce(upper(nullif(btrim(p.unidade), '')), 'UN') as unidade_base,
            p.caixa_master_unidade,
            p.caixa_master_quantidade::text as caixa_master_fator,
            tpi.preco_cents::text as preco_unitario_cents,
            tpi_cm.preco_cents::text as preco_caixa_master_cents,
            est.saldo::text as estoque_disponivel_base
       from core.produto p
       ${SQL_JOINS_PRODUTO_CATALOGO}
      where p.deleted_at is null
        and p.ativo = true
        and ($3::uuid[] is null or p.id <> all($3::uuid[]))
        and (est.saldo is null or est.saldo > 0)
      order by (coalesce(est.saldo, 0) > 0) desc, coalesce(est.saldo, 0) desc, p.nome
      limit $4`,
    [cliente.tabela_preco_id, cliente.filial_id, excluidos, lim],
  );

  const candidatosCatalogoFilial: CandidatoMixSugestaoIa[] = catalogoRes.rows.map((row) => ({
    ...mapearProdutoCatalogo(row),
    origem_candidato: 'catalogo_filial',
    frequencia_pedidos: 0,
    quantidade_media_sugerida: 1,
    clientes_distintos_anonimos: 0,
    motivo_anonimo: 'Disponível na tabela do cliente com estoque na filial',
  }));

  const fonteMix: FonteMixSugestaoIa =
    candidatosHistoricoCliente.length > 0 ? 'historico_cliente' : fonteRegional;

  return {
    fonte_mix: fonteMix,
    escopo_geografico_usado: escopoGeograficoUsado,
    clientes_no_perfil: clientesNoPerfil,
    ticket_medio_historico_cliente_cents: ticketMedioHistoricoClienteCents,
    ticket_medio_perfil_regiao_cents: ticketMedioPerfilRegiaoCents,
    candidatos_historico_cliente: candidatosHistoricoCliente,
    candidatos_perfil_regiao: candidatosPerfilRegiao,
    candidatos_catalogo_filial: candidatosCatalogoFilial,
  };
}

export const fonteDadosFerramentasIaNoBanco: FonteDadosFerramentasIa = {
  async buscarClientesCarteira(db, carteira, termo, limite) {
    const lim = Math.min(10, Math.max(1, Math.trunc(limite || 5)));
    const filtroCarteira = carteira === 'tenant' ? null : [...carteira];
    if (filtroCarteira && filtroCarteira.length === 0) return [];
    const q = termo?.trim() ? `%${termo.trim()}%` : null;
    const r = await db.query<LinhaClienteCarteiraSql>(
      `${SQL_SELECT_CLIENTE_CARTEIRA}
        where c.deleted_at is null
          and c.ativo = true
          and ($1::uuid[] is null or c.id = any($1::uuid[]))
          and ($2::text is null or c.nome_fantasia ilike $2 or c.razao_social ilike $2 or c.codigo_fdv ilike $2 or c.external_id ilike $2)
        order by nome
        limit $3`,
      [filtroCarteira, q, lim],
    );
    return r.rows.map(mapearClienteCarteira);
  },

  buscarClientePorIdCarteira,

  async lerHistoricoComprasCliente(db, clienteId, ultimosPedidos) {
    const lim = Math.min(10, Math.max(1, Math.trunc(ultimosPedidos || 5)));
    const resumo = await db.query<{ total_pedidos: string; ticket_medio_cents: string | null }>(
      `select count(*)::text as total_pedidos, round(avg(total_cents))::text as ticket_medio_cents
         from (
           select total_cents
             from vendedor.pedido
            where cliente_id = $1 and deleted_at is null and status in ('approved', 'sent_to_erp', 'integrated', 'invoiced_partial', 'invoiced')
            order by created_at desc, id desc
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
         join (
           select id from vendedor.pedido
            where cliente_id = $1 and deleted_at is null and status in ('approved', 'sent_to_erp', 'integrated', 'invoiced_partial', 'invoiced')
            order by created_at desc, id desc
            limit $2
         ) p on p.id = pi.pedido_id
         left join core.produto pr on pr.id = pi.produto_id
        where pi.deleted_at is null
        group by pi.produto_id, pr.sku, pr.nome, pi.produto_nome
        order by count(*) desc, sum(pi.quantidade) desc, pi.produto_id
        limit case when $2 = 1 then null else 10 end`,
      [clienteId, lim],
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

  buscarProdutosCatalogo: buscarPecasOrcamento,
  confirmarSugestoes: confirmarSugestoesOrcamento,

  async sugerirCrossSellEMix(db, cliente, modo, productIdsBase) {
    const exigeVinculo = modo !== 'mix_valor_alvo';
    if (exigeVinculo && !productIdsBase.length) return [];
    // Busca candidatos com preço na tabela do cliente e estoque na filial (sem custo — RN-CORE-18)
    const base = productIdsBase.length > 0 ? [...productIdsBase] : null;
    const r = await db.query<LinhaProdutoCatalogoSql>(
      `select p.id as product_id,
              p.sku,
              p.nome,
              pc.aplicacoes as aplicacao,
              coalesce(upper(nullif(btrim(p.unidade), '')), 'UN') as unidade_base,
              p.caixa_master_unidade,
              p.caixa_master_quantidade::text as caixa_master_fator,
              tpi.preco_cents::text as preco_unitario_cents,
              tpi_cm.preco_cents::text as preco_caixa_master_cents,
              est.saldo::text as estoque_disponivel_base
         from core.produto p
         ${SQL_JOINS_PRODUTO_CATALOGO}
        where p.deleted_at is null
          and p.ativo = true
          and est.saldo > 0 and tpi.preco_cents > 0
          and ($3::uuid[] is null or p.id <> all($3::uuid[]))
          and (not $4::boolean or exists (
            select 1 from catalogo.produto_relacao r
             where r.produto_id = any($3::uuid[]) and r.relacionado_id = p.id
               and r.tipo = 'complementar' and r.ativo and r.deleted_at is null
          ))
        order by est.saldo desc, p.nome, p.id
        limit 10`,
      [cliente.tabela_preco_id, cliente.filial_id, base, exigeVinculo],
    );
    return r.rows.map(mapearProdutoCatalogo);
  },

  sugerirMixPerfilRegiao: sugerir_mix_perfil_regiao,

  async buscarProdutosPorIds(db, cliente, productIds) {
    if (productIds.length === 0) return [];
    const r = await db.query<LinhaProdutoCatalogoSql>(
      `select p.id as product_id,
              p.sku,
              p.nome,
              pc.aplicacoes as aplicacao,
              coalesce(upper(nullif(btrim(p.unidade), '')), 'UN') as unidade_base,
              p.caixa_master_unidade,
              p.caixa_master_quantidade::text as caixa_master_fator,
              tpi.preco_cents::text as preco_unitario_cents,
              tpi_cm.preco_cents::text as preco_caixa_master_cents,
              est.saldo::text as estoque_disponivel_base
         from core.produto p
         ${SQL_JOINS_PRODUTO_CATALOGO}
        where p.deleted_at is null and p.ativo and p.id = any($3::uuid[])`,
      [cliente.tabela_preco_id, cliente.filial_id, [...productIds]],
    );
    return r.rows.map(mapearProdutoCatalogo);
  },

  async buscarPagamentoPadrao(db) {
    const f = await db.query<{ id: string; nome: string }>(
      `select id, nome from vendedor.forma_pagamento where deleted_at is null and ativo = true order by ordem, codigo limit 1`,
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
    const p = await db.query<{ id: string; descricao: string }>(
      `select id, descricao from vendedor.prazo_pagamento where forma_pagamento_id = $1 and deleted_at is null and ativo = true order by ordem, codigo limit 1`,
      [forma.id],
    );
    return {
      forma_pagamento_id: forma.id,
      forma_pagamento_nome: forma.nome,
      prazo_pagamento_id: p.rows[0]?.id ?? null,
      prazo_pagamento_nome: p.rows[0]?.descricao ?? null,
    };
  },

  resolverPagamentoParaCliente,
};
