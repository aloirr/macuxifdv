/**
 * Consulta `catalogo.sugestoes_pedido@1` no aparelho (T-0071 §4.2): lê só as linhas locais do Catálogo
 * (`produto_relacao`, `cliente_tabela_preco`, `tabela_preco`, `tabela_preco_item`, `estoque_saldo`) e decide com o mesmo
 * domain da API. Funciona sem sinal.
 */
import { implementarConsultaAparelho } from '@macuxi/platform-sdk';
import {
  CONSULTA_SUGESTOES_PEDIDO,
  type ClienteTabelaPrecoSync,
  type DepositoSync,
  type EstoqueSaldoSync,
  type ItemTabelaPreco,
  type ProdutoRelacaoSync,
  type TabelaPrecoItemSync,
  type TabelaPrecoSync,
} from '../contracts';
import type { ClienteSync, FilialSync, ProdutoSync } from '@macuxi/core/contracts';
import { filialDoClienteLocal, filialDoPreco } from '../domain/preco-filial';
import { precosDoCliente } from '../domain/precos-cliente';
import { sugestoesDoPedido, vendaveisDe } from '../domain/sugestoes';
import { verPrecoDoPerfil } from '../domain/visibilidade';

const VAZIA = () => ({ complementares: [], superiores: [] });

export const consultaSugestoesPedidoAparelho = implementarConsultaAparelho(CONSULTA_SUGESTOES_PEDIDO, async (entrada, ctx) => {
  const perfil = ctx.usuario()?.perfil ?? null;
  // sem usuário logado não há perfil para liberar o preço (falha fechada)
  const verPreco = perfil !== null && verPrecoDoPerfil(perfil, ctx.parametros());
  if (!verPreco) return VAZIA();

  const vinculo = (await ctx.linhas<ClienteTabelaPrecoSync>('cliente_tabela_preco')).find((l) => l.cliente_id === entrada.cliente_id && !l.deleted_at);
  if (!vinculo) return VAZIA();
  const [tabela] = await ctx.linhasPorIds<TabelaPrecoSync>('tabela_preco', [vinculo.tabela_preco_id]);
  if (!tabela || !tabela.ativo || tabela.deleted_at) return VAZIA();
  const tabelaId = vinculo.tabela_preco_id;

  const doPedido = new Set(entrada.produto_ids);
  const relacoes = (await ctx.linhas<ProdutoRelacaoSync>('produto_relacao')).filter((l) => doPedido.has(l.produto_id) && !l.deleted_at && l.ativo);
  const candidatos = [...new Set(relacoes.map((l) => l.relacionado_id))];
  if (candidatos.length === 0) return VAZIA();
  const alvo = new Set(candidatos);

  // RN-CORE-39: preço da filial do preço (cliente, ou padrão por fallback de tabela) e estoque da filial do cliente; sem filiais no aparelho, como antes
  const [cliente] = await ctx.linhasPorIds<ClienteSync>('cliente', [entrada.cliente_id]);
  const local = filialDoClienteLocal(cliente?.filial_id, await ctx.linhas<FilialSync>('filial'));
  const daTabela = (await ctx.linhas<TabelaPrecoItemSync>('tabela_preco_item')).filter((l) => l.tabela_preco_id === tabelaId && !l.deleted_at);
  const filial = local ? filialDoPreco({ tabelaId, filialCliente: local.filialCliente, filialPadrao: local.filialPadrao, filiaisComItens: [...new Set(daTabela.flatMap((l) => (l.filial_id ? [l.filial_id] : [])))] }) : null;
  const itens: ItemTabelaPreco[] = daTabela
    .filter((l) => alvo.has(l.produto_id) && (filial === null || l.filial_id === undefined || l.filial_id === filial.filialId))
    .map((l) => ({ price_table_id: tabelaId, product_id: l.produto_id, price_cents: l.preco_cents, valid_from: l.vigencia_inicio, valid_to: l.vigencia_fim, unit: l.unidade ?? null }));
  const unidadesBase = new Map<string, string>();
  const prodsLocais = await ctx.linhasPorIds<ProdutoSync>('produto', candidatos).catch(() => [] as ProdutoSync[]);
  for (const p of prodsLocais) {
    if (p?.unidade) unidadesBase.set(p.id, p.unidade);
  }
  const precos = precosDoCliente({ produtoIds: candidatos, tabelaId, itens, em: entrada.em, agora: ctx.agora().toISOString(), verPreco, ...(unidadesBase.size > 0 ? { unidadesBase } : {}) });

  const saldos = new Map<string, number>();
  // sem a entidade `deposito` no aparelho (carga antiga), não filtra por filial em vez de falhar (RN-CORE-39)
  const filialDoDeposito = local ? new Map((await ctx.linhas<DepositoSync>('deposito').catch(() => [] as DepositoSync[])).map((d) => [d.id, d.filial_id])) : null;
  for (const s of await ctx.linhas<EstoqueSaldoSync>('estoque_saldo')) {
    if (s.deleted_at || !alvo.has(s.produto_id)) continue;
    const f = filialDoDeposito?.get(s.deposito_id);
    if (local && f !== undefined && f !== local.filialCliente) continue;
    saldos.set(s.produto_id, (saldos.get(s.produto_id) ?? 0) + Number(s.quantidade));
  }

  return sugestoesDoPedido(relacoes, entrada.produto_ids, vendaveisDe(precos, saldos), entrada.limite, verPreco);
});
