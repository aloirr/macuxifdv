/** Consultas do Core a outros módulos (ADR 0012). SQL só em `core.*`, na transação de quem chama (RLS do tenant). */
import { quantidadeDoBanco } from '@macuxi/comum/quantidade';
import { implementarConsulta } from '@macuxi/platform-sdk';
import {
  CONSULTA_CADASTRO_CLIENTE,
  CONSULTA_CADASTRO_RESUMO,
  CONSULTA_FINANCEIRO_CLIENTE,
  type FinanceiroClienteSaida,
  CONSULTA_PROMOTOR_VE_PEDIDOS,
  CONSULTA_CALENDARIO_METAS,
  PARAMETRO_DIAS_UTEIS,
  CONSULTA_USUARIOS_RESUMO,
  CONSULTA_PRODUTOS_POR_SKU,
  type ProdutosPorSkuSaida,
  type UsuariosResumoSaida,
  PARAMETRO_CAMPOS_OBRIGATORIOS,
  type CadastroClienteSaida,
  type IndicadorIeDest,
  type CadastroResumoSaida,
} from '../contracts';
import { cadastroCompleto, camposExigidos } from '../domain/cadastro';
import { calendarioDoTenant } from '../domain/meta-do-dia';
import { dataLocal } from '../domain/checkin';
import { financeiroDoCliente } from '../domain/pagamento-cliente';
import { descontoMaximoAplicavel } from '../domain/produto-preco';
import { filialEfetiva } from '../domain/filial';
import { filiaisDoTenant } from './filiais';
import { padraoDeDesconto } from './produtos';
import { lerPromotorVePedidos } from './promotor-pedidos';

export const consultaCadastroResumo = implementarConsulta(CONSULTA_CADASTRO_RESUMO, async (entrada, ctx): Promise<CadastroResumoSaida> => {
  // Sequencial: um único cliente de banco na transação.
  const lista = async (ids: string[], sql: string, extra: unknown[] = []) => (ids.length === 0 ? [] : (await ctx.db.query(sql, [ids, ...extra])).rows);
  const clientes = (
    entrada.cliente_ids.length === 0 && entrada.cliente_external_ids.length === 0
      ? []
      : (
          await ctx.db.query(
    // bloqueado (T-0073 / RN-VEN-13): `cliente_financeiro.bloqueado` do próprio Core; sem linha financeira = não bloqueado
    `select c.id, c.razao_social, c.nome_fantasia, c.documento, c.logradouro, c.numero, c.bairro, c.cidade, c.uf, c.ativo, c.external_id, c.inscricao_estadual, c.ind_ie_dest, c.cep, c.cadastro_incompleto, c.cadastro_campos_faltantes, c.canal, c.filial_id, c.prazo_medio_max_dias, c.formas_pagamento,
            coalesce(f.bloqueado, false) as bloqueado
       from core.cliente c left join core.cliente_financeiro f on f.cliente_id = c.id and f.deleted_at is null
      where c.deleted_at is null and (c.id = any($1::uuid[]) or c.external_id = any($2::text[])) order by c.id`,
            [entrada.cliente_ids, entrada.cliente_external_ids],
          )
        ).rows
  ) as CadastroResumoSaida['clientes'];
  const produtos = (
    entrada.produto_ids.length === 0 && entrada.produto_external_ids.length === 0
      ? []
      : (
          await ctx.db.query(
            'select id, sku, nome, unidade, ativo, external_id, marca, categoria, ean, caixa_master_unidade, caixa_master_quantidade::float8 as caixa_master_quantidade, caixa_master_ean, preco_venda_cents::float8 as preco_venda_cents, desconto_maximo_pct::float8 as desconto_maximo_pct from core.produto where deleted_at is null and (id = any($1::uuid[]) or external_id = any($2::text[])) order by id',
            [entrada.produto_ids, entrada.produto_external_ids],
          )
        ).rows
  ) as Array<CadastroResumoSaida['produtos'][number]>;
  if (produtos.length > 0) {
    // RN-VEN-11: desconto máximo efetivo = próprio ?? padrão do tenant ?? 15 (o Vendedor calcula o preço mínimo com isso)
    const padrao = await padraoDeDesconto(ctx.db);
    for (const p of produtos) {
      const r = p as unknown as { preco_venda_cents: number | null; desconto_maximo_pct: number | null };
      p.preco_venda_cents = r.preco_venda_cents ?? null;
      p.desconto_maximo_pct = descontoMaximoAplicavel(r.desconto_maximo_pct, padrao);
    }
    const unidades = await lista(
      produtos.map((p) => p.id),
      'select produto_id, unidade, fator, padrao, ativo, external_id from core.produto_unidade where deleted_at is null and produto_id = any($1::uuid[]) order by produto_id, unidade',
    );
    for (const p of produtos) {
      // ADR 0076: `fator` é numeric no banco (texto no node-pg); sai como número, com até 4 casas
      const listaUn = unidades.filter((u) => u.produto_id === p.id).map(({ produto_id: _p, ...u }) => ({ ...u, fator: quantidadeDoBanco(u.fator as string | number) })) as NonNullable<typeof p.unidades>;
      // Frente B (0127): se o produto tem Caixa Master em core.produto e ainda não há linha equivalente, expõe-na também em unidades
      if (p.caixa_master_unidade && p.caixa_master_quantidade && p.caixa_master_quantidade > 0 && !listaUn.some((u) => u.unidade === p.caixa_master_unidade)) {
        if (!listaUn.some((u) => u.unidade === p.unidade)) {
          listaUn.unshift({ unidade: p.unidade, fator: 1, padrao: true, ativo: true, external_id: null });
        }
        listaUn.push({ unidade: p.caixa_master_unidade, fator: p.caixa_master_quantidade, padrao: false, ativo: true, external_id: null });
      }
      p.unidades = listaUn;
    }
  }
  const usuarios = await lista(entrada.usuario_ids, 'select id, nome, perfil, external_id, desconto_limita_item, desconto_limita_pedido, desconto_maximo_pedido_permil from core.usuario where deleted_at is null and id = any($1::uuid[]) order by id');
  // Endereços: os pedidos em endereco_ids e, sempre, o principal de cada cliente pedido (T-0061 §4.1).
  const enderecos =
    clientes.length === 0 && entrada.endereco_ids.length === 0
      ? []
      : (
          await ctx.db.query(
            `select id, cliente_id, tipo, logradouro, numero, complemento, bairro, cidade, uf, codigo_uf, codigo_municipio, cep, principal, ativo, external_id
               from core.cliente_endereco
              where deleted_at is null and (id = any($1::uuid[]) or (principal and cliente_id = any($2::uuid[])))
              order by cliente_id, id`,
            [entrada.endereco_ids, clientes.map((c) => c.id)],
          )
        ).rows;
  if (clientes.length > 0) {
    // T-0149 / RN-CORE-39: a filial EFETIVA do cliente (nula, apagada ou inativa = padrão), nunca a bruta
    const filiais = await filiaisDoTenant(ctx.db);
    if (filiais.some((f) => f.padrao)) for (const c of clientes) c.filial_id = filialEfetiva((c as { filial_id?: string | null }).filial_id ?? null, filiais).id;
  }
  return { clientes, produtos, usuarios, enderecos } as CadastroResumoSaida;
});

/** RN-CORE-16 / RN-INT-14: confere o lote contra os campos exigidos do tenant. Em um lote legado, reaproveita o indicador fiscal já conhecido pelo tenant. */
export const consultaCadastroCliente = implementarConsulta(CONSULTA_CADASTRO_CLIENTE, async (entrada, ctx): Promise<CadastroClienteSaida> => {
  const exigidos = camposExigidos(ctx.parametros()[PARAMETRO_CAMPOS_OBRIGATORIOS]);
  const semIndicador = exigidos.includes('inscricao_estadual') ? entrada.clientes.filter((c) => c.ind_ie_dest == null).map((c) => c.chave) : [];
  const anteriores = new Map<string, IndicadorIeDest>();
  if (semIndicador.length > 0) {
    const { rows } = await ctx.db.query(
      'select external_id, ind_ie_dest from core.cliente where deleted_at is null and ind_ie_dest is not null and external_id = any($1::text[])',
      [semIndicador],
    );
    for (const linha of rows as Array<{ external_id: string; ind_ie_dest: IndicadorIeDest }>) anteriores.set(linha.external_id, linha.ind_ie_dest);
  }
  return {
    resultados: entrada.clientes.map(({ chave, ...dados }) => {
      const r = cadastroCompleto({ ...dados, ind_ie_dest: dados.ind_ie_dest ?? anteriores.get(chave) }, exigidos);
      return { chave, completo: r.completo, campos_faltantes: r.campos_faltantes };
    }),
  };
});

/**
 * RN-CORE-01 / RN-PRO-01 (T-0061): o promotor vê pedidos neste tenant? Lida do banco a CADA chamada, na transação de quem
 * pergunta (RLS): sem cache e sem valor em JWT/sessão. Sem registro = ligado.
 */
export const consultaPromotorVePedidos = implementarConsulta(CONSULTA_PROMOTOR_VE_PEDIDOS, async (_entrada, ctx) => ({ ligado: await lerPromotorVePedidos(ctx.db) }));

/** RN-TRE-07 (T-0058): usuários do tenant sob RLS, até 500 por página (cursor por id). Sem e-mail/senha; removido fora, inativo dentro. */
export const consultaUsuariosResumo = implementarConsulta(CONSULTA_USUARIOS_RESUMO, async (entrada, ctx): Promise<UsuariosResumoSaida> => {
  const ids = entrada.usuario_ids ?? [];
  const porIds = ids.length > 0;
  const limite = porIds ? Math.min(ids.length, 500) : entrada.limite;
  const rows = (
    await ctx.db.query(
      `select id, nome, perfil, equipe_id, null::uuid as regional_id, ativo
         from core.usuario
        where deleted_at is null
          and ($1::uuid[] is null or id = any($1::uuid[]))
          and ($2::uuid is null or id > $2::uuid)
        order by id
        limit $3`,
      [porIds ? ids : null, porIds ? null : (entrada.apos_id ?? null), limite + 1],
    )
  ).rows as UsuariosResumoSaida['usuarios'];
  const temMais = !porIds && rows.length > limite;
  const usuarios = temMais ? rows.slice(0, limite) : rows;
  return { usuarios, proximo_cursor: temMais ? usuarios[usuarios.length - 1]!.id : null };
});

/** T-0089 / RN-VEN-12/13: lê só `cliente_financeiro` e `titulo` do Core; o "hoje" é a data no fuso do tenant. */
export const consultaFinanceiroCliente = implementarConsulta(CONSULTA_FINANCEIRO_CLIENTE, async (entrada, ctx): Promise<FinanceiroClienteSaida> => {
  const fin = (
    await ctx.db.query(
      `select limite_cents::float8 as limite_cents, saldo_aberto_cents::float8 as saldo_aberto_cents, credito_disponivel_cents::float8 as credito_disponivel_cents,
              credito_devolucao_cents::float8 as credito_devolucao_cents,
              bloqueado, motivo_bloqueio, to_char(atualizado_erp_em at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as atualizado_erp_em
         from core.cliente_financeiro where deleted_at is null and cliente_id = $1`,
      [entrada.cliente_id],
    )
  ).rows[0] as Parameters<typeof financeiroDoCliente>[0] | undefined;
  if (!fin) return { financeiro: null };
  const titulos = (
    await ctx.db.query(
      `select to_char(vencimento, 'YYYY-MM-DD') as vencimento, saldo_cents::float8 as saldo_cents, situacao
         from core.titulo where deleted_at is null and cliente_id = $1 and situacao = 'aberto'`,
      [entrada.cliente_id],
    )
  ).rows as Array<{ vencimento: string; saldo_cents: number; situacao: 'aberto' }>;
  return { financeiro: financeiroDoCliente(fin, titulos, dataLocal(ctx.agora(), ctx.fuso())) };
});

/**
 * RN-CORE-26 (T-0124): semana de dias úteis do tenant para o Gestor. Vem de `ctx.parametros()` (parâmetros do módulo dono,
 * lidos na requisição), validada por `calendarioDoTenant`; ausente ou inválida = segunda a sábado. Feriados do tenant: vazia
 * até existir o cadastro.
 */
export const consultaCalendarioMetas = implementarConsulta(CONSULTA_CALENDARIO_METAS, async (_entrada, ctx) => {
  const valor = ctx.parametros()[PARAMETRO_DIAS_UTEIS];
  const cal = calendarioDoTenant([{ modulo: 'core', chave: PARAMETRO_DIAS_UTEIS, valor }]);
  return { dias_uteis_semana: [...cal.dias_uteis_semana], feriados: [...(cal.feriados ?? [])] };
});

/** T-0174: produtos do tenant (RLS, não removidos, ativos ou não) por SKU exato, SKU sem maiúsculas ou EAN. O desempate é do Catálogo. */
export const consultaProdutosPorSku = implementarConsulta(CONSULTA_PRODUTOS_POR_SKU, async (entrada, ctx): Promise<ProdutosPorSkuSaida> => {
  const codigos = [...new Set(entrada.codigos)];
  const r = await ctx.db.query(
    `select id, sku, ean, ativo from core.produto
      where deleted_at is null and (sku = any($1::text[]) or lower(sku) = any($2::text[]) or ean = any($1::text[]))
      order by sku, id`,
    [codigos, codigos.map((c) => c.toLowerCase())],
  );
  return { produtos: r.rows as ProdutosPorSkuSaida['produtos'] };
});
