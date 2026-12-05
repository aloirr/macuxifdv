/**
 * Consulta `catalogo.precos_cliente@1` no aparelho (ADR 0012): lê só as linhas locais do Catálogo (pull de
 * `cliente_tabela_preco`, `tabela_preco` e `tabela_preco_item`) e decide com o mesmo domain da API.
 */
import { implementarConsultaAparelho } from '@macuxi/platform-sdk';
import { CONSULTA_PRECOS_CLIENTE, type ClienteTabelaPrecoSync, type ItemTabelaPreco, type TabelaEscalonadaSync, type TabelaPrecoItemSync, type TabelaPrecoSync } from '../contracts';
import type { ClienteSync, FilialSync, ProdutoSync } from '@macuxi/core/contracts';
import type { LinhaEscalonada } from '../domain/escalonada';
import { filialDoClienteLocal, filialDoPreco, type FilialDoPreco } from '../domain/preco-filial';
import { precosDoCliente } from '../domain/precos-cliente';
import { cargaOnlineDoShell } from './lib/carga-online';
import { portaDaCarga, precosClienteOnline } from './lib/consultas-online';
import { verPrecoDoPerfil } from '../domain/visibilidade';

export const consultaPrecosClienteAparelho = implementarConsultaAparelho(CONSULTA_PRECOS_CLIENTE, async (entrada, ctx) => {
  // ADR 0054: catálogo ainda carregando = preço do cliente pela API (que revalida RN-CAT-05); depois da carga, aparelho
  const online = portaDaCarga('catalogo.precos_cliente@1', cargaOnlineDoShell());
  if (online) return precosClienteOnline(online, entrada);
  const perfil = ctx.usuario()?.perfil ?? null;
  // sem usuário logado não há perfil para liberar o preço (falha fechada)
  const verPreco = perfil !== null && verPrecoDoPerfil(perfil, ctx.parametros());
  let tabelaId: string | null = null;
  let tabelaNome: string | null = null;
  let itens: ItemTabelaPreco[] = [];
  let faixas: LinhaEscalonada[] = [];
  let filial: FilialDoPreco | null = null;
  const unidadesBase = new Map<string, string>();
  if (verPreco) {
    const vinculos = (await ctx.linhas<ClienteTabelaPrecoSync>('cliente_tabela_preco')).filter((l) => l.cliente_id === entrada.cliente_id && !l.deleted_at);
    const candidata = vinculos[0]?.tabela_preco_id ?? null;
    if (candidata) {
      const [tabela] = await ctx.linhasPorIds<TabelaPrecoSync>('tabela_preco', [candidata]);
      if (tabela && tabela.ativo && !tabela.deleted_at) {
        tabelaId = candidata;
        tabelaNome = tabela.nome ?? null;
      }
    }
    if (tabelaId) {
      const id = tabelaId;
      const pedidos = new Set(entrada.produto_ids);
      const todos = (await ctx.linhas<TabelaPrecoItemSync>('tabela_preco_item')).filter((l) => l.tabela_preco_id === id && !l.deleted_at);
      // RN-CORE-39: filial do preço (cliente, ou padrão por fallback de tabela). Sem filiais no aparelho (ainda não sincronizou): sem filtro, como antes.
      const [cliente] = await ctx.linhasPorIds<ClienteSync>('cliente', [entrada.cliente_id]);
      const local = filialDoClienteLocal(cliente?.filial_id, await ctx.linhas<FilialSync>('filial'));
      if (local) {
        filial = filialDoPreco({ tabelaId: id, filialCliente: local.filialCliente, filialPadrao: local.filialPadrao, filiaisComItens: [...new Set(todos.flatMap((l) => (l.filial_id ? [l.filial_id] : [])))] });
      }
      itens = todos
        .filter((l) => pedidos.has(l.produto_id) && (filial === null || l.filial_id === undefined || l.filial_id === filial.filialId))
        .map((l) => ({ price_table_id: id, product_id: l.produto_id, price_cents: l.preco_cents, valid_from: l.vigencia_inicio, valid_to: l.vigencia_fim, unit: l.unidade ?? null }));
      const prodsLocais = await ctx.linhasPorIds<ProdutoSync>('produto', [...pedidos]).catch(() => [] as ProdutoSync[]);
      for (const p of prodsLocais) {
        if (p?.unidade) unidadesBase.set(p.id, p.unidade);
      }
      // RN-VEN-23: faixas dos produtos pedidos, da tabela do cliente ou gerais (a vigência e o desempate são do domain)
      faixas = (await ctx.linhas<TabelaEscalonadaSync>('tabela_escalonada')).filter((l) => !l.deleted_at && l.ativo && pedidos.has(l.produto_id) && (l.tabela_preco_id === null || l.tabela_preco_id === id));
    }
  }
  return precosDoCliente({ produtoIds: entrada.produto_ids, tabelaId, tabelaNome, itens, em: entrada.em, agora: ctx.agora().toISOString(), verPreco, faixas, fuso: ctx.usuario()?.fuso, filial, ...(unidadesBase.size > 0 ? { unidadesBase } : {}) });
});
