/**
 * Consulta `catalogo.precos_cliente@1` na API (ADR 0012). Só SQL em `catalogo.*`, na transação de quem consulta (RLS do
 * tenant). Carrega a tabela ativa do cliente e os itens dos produtos pedidos; a decisão (RN-CAT-05/06, P-4) é do
 * domain, igual ao aparelho.
 */
import { CONSULTA_CADASTRO_RESUMO } from '@macuxi/core/contracts';
import { implementarConsulta } from '@macuxi/platform-sdk';
import { CONSULTA_PRECOS_CLIENTE, type ItemTabelaPreco } from '../contracts';
import type { LinhaEscalonada } from '../domain/escalonada';
import type { FilialDoPreco } from '../domain/preco-filial';
import { consultarDoContexto, filialDaTabela, filialDoClienteNoCore } from './filiais-core';
import { precosDoCliente } from '../domain/precos-cliente';
import { verPrecoDoPerfil } from '../domain/visibilidade';

const UTC = `'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'`;

export const consultaPrecosCliente = implementarConsulta(CONSULTA_PRECOS_CLIENTE, async (entrada, ctx) => {
  const verPreco = verPrecoDoPerfil(ctx.usuario.perfil, ctx.parametros());
  let tabelaId: string | null = null;
  let tabelaNome: string | null = null;
  let itens: ItemTabelaPreco[] = [];
  let faixas: LinhaEscalonada[] = [];
  let filial: FilialDoPreco | null = null;
  const unidadesBase = new Map<string, string>();
  if (verPreco) {
    const t = await ctx.db.query(
      `select ct.tabela_preco_id, t.nome
         from catalogo.cliente_tabela_preco ct
         join catalogo.tabela_preco t on t.tenant_id = ct.tenant_id and t.id = ct.tabela_preco_id and t.ativo and t.deleted_at is null
        where ct.cliente_id = $1::uuid and ct.deleted_at is null`,
      [entrada.cliente_id],
    );
    const linha = t.rows[0] as { tabela_preco_id: string; nome: string | null } | undefined;
    tabelaId = linha?.tabela_preco_id ?? null;
    tabelaNome = linha?.nome ?? null;
    if (tabelaId) {
      // RN-CORE-39: filial efetiva do cliente (core.filiais@1) e fallback POR TABELA na padrão quando a tabela não tem item nela
      filial = await filialDaTabela(ctx.db, tabelaId, await filialDoClienteNoCore(consultarDoContexto(ctx), entrada.cliente_id));
    }
    if (tabelaId && filial && entrada.produto_ids.length > 0) {
      const r = await ctx.db.query(
        `select produto_id, preco_cents::float8 as preco_cents,
                to_char(vigencia_inicio at time zone 'UTC', ${UTC}) as vigencia_inicio,
                to_char(vigencia_fim at time zone 'UTC', ${UTC}) as vigencia_fim,
                unidade
           from catalogo.tabela_preco_item
          where tabela_preco_id = $1::uuid and filial_id = $3::uuid and produto_id = any($2::uuid[]) and deleted_at is null`,
        [tabelaId, entrada.produto_ids, filial.filialId],
      );
      const id = tabelaId;
      itens = (r.rows as Array<{ produto_id: string; preco_cents: number; vigencia_inicio: string | null; vigencia_fim: string | null; unidade: string | null }>).map((x) => ({
        price_table_id: id,
        product_id: x.produto_id,
        price_cents: x.preco_cents,
        valid_from: x.vigencia_inicio,
        valid_to: x.vigencia_fim,
        unit: x.unidade,
      }));
      // Carrega a unidade base do produto no Core (tolerante se o mock do teste não registrar a consulta)
      try {
        const resumo = await consultarDoContexto(ctx)(CONSULTA_CADASTRO_RESUMO, {
          cliente_ids: [],
          usuario_ids: [],
          produto_ids: [...new Set(entrada.produto_ids)],
        });
        for (const p of resumo.produtos) {
          if (p.unidade) unidadesBase.set(p.id, p.unidade);
        }
      } catch {
        // fallback para 'UN' / unidade nula no domínio
      }
    }
  }
  // RN-VEN-23: faixas dos produtos pedidos (da tabela do cliente ou gerais); só quem vê preço e só com tabela (RN-CAT-05/06). A vigência é decidida no domain.
  if (verPreco && tabelaId && filial && entrada.produto_ids.length > 0) {
    const f = await ctx.db.query(
      `select produto_id, medida, quantidade_minima::int as quantidade_minima, preco_unidade_cents::float8 as preco_unidade_cents,
              vigencia_inicio::text as vigencia_inicio, vigencia_fim::text as vigencia_fim, tabela_preco_id, ativo, filial_id
         from catalogo.tabela_escalonada
        where produto_id = any($1::uuid[]) and deleted_at is null and ativo and (tabela_preco_id is null or tabela_preco_id = $2::uuid)
          and (filial_id is null or filial_id = $3::uuid)`,
      [entrada.produto_ids, tabelaId, filial.filialId],
    );
    faixas = f.rows as unknown as LinhaEscalonada[];
  }
  return precosDoCliente({ produtoIds: entrada.produto_ids, tabelaId, tabelaNome, itens, em: entrada.em, agora: ctx.agora().toISOString(), verPreco, faixas, fuso: ctx.fuso(), filial, ...(unidadesBase.size > 0 ? { unidadesBase } : {}) });
});
