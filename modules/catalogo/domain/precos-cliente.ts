/**
 * Preços de uma lista de produtos na tabela do cliente (`catalogo.precos_cliente@1`, ADR 0012). Função pura: a API
 * (SQL) e o aparelho (linhas locais) só carregam os dados e chamam esta função, então decidem igual.
 * RN-CAT-06 (fora da tabela do cliente = sem preço, nunca a tabela padrão), RN-CAT-05 (promotor sem preço), RN-VEN-23 (faixas vigentes), RN-CORE-39 (preço da filial do cliente, com fallback por tabela na padrão),
 * P-4 (preço pela data do pedido, até 7 dias para trás e nunca no futuro).
 */
import { DIAS_RETROATIVO_PRECO, type ItemTabelaPreco, type PrecosClienteSaida } from '../contracts';
import { dataCivilNoFuso, faixasDoProduto, type LinhaEscalonada } from './escalonada';
import { MENSAGEM_SEM_PRECO_CLIENTE, precoVisivel } from './preco';
import type { FilialDoPreco } from './preco-filial';

/** RN-CAT-05: o perfil não tem direito ao preço. */
export const MOTIVO_PERFIL_SEM_PRECO = 'Preço não disponível para o seu perfil.';

/** P-4: `em` limitado a `[agora − 7 dias, agora]`. Ambos em ISO UTC. */
export function dataDoPreco(em: string, agora: string): string {
  const fim = Date.parse(agora);
  const ini = fim - DIAS_RETROATIVO_PRECO * 86_400_000;
  const t = Date.parse(em);
  if (Number.isNaN(fim) || Number.isNaN(t)) throw new RangeError('Informe as datas em ISO 8601 UTC.');
  return new Date(Math.min(Math.max(t, ini), fim)).toISOString();
}

export interface EntradaPrecosCliente {
  produtoIds: readonly string[];
  /** Tabela ativa do cliente; nula = cliente sem tabela (ou tabela inativa/removida). */
  tabelaId: string | null;
  /** Nome da tabela (opcional, aditivo); só sai na resposta com a tabela do cliente. */
  tabelaNome?: string | null;
  /** Itens da tabela do cliente (qualquer vigência); os de outras tabelas são ignorados. */
  itens: readonly ItemTabelaPreco[];
  /** Data pedida pelo consumidor e relógio de quem responde (ISO UTC). */
  em: string;
  agora: string;
  /** `podeVerPrecoEstoque(perfil, parametros)` (RN-CAT-05). */
  verPreco: boolean;
  /** Linhas da tabela escalonada dos produtos pedidos (RN-VEN-23; qualquer vigência, o domain filtra). Ausente = sem faixas. */
  faixas?: readonly LinhaEscalonada[];
  /** Fuso do tenant: a vigência das faixas é em data civil nele (padrão America/Manaus). */
  fuso?: string | null;
  /** RN-CORE-39: filial usada no preço (`filialDoPreco`); os `itens` já vêm só dela. Ausente = chamador sem filial (saída sem os campos de filial). */
  filial?: FilialDoPreco | null;
  /** Unidade base cadastrada de cada produto (`produto_id -> unidade`, ex.: 'UN', 'L', 'KG'); ausente = assume 'UN' ou unidade nula legada. */
  unidadesBase?: ReadonlyMap<string, string>;
}

const unidadeNormalizada = (u: string | null | undefined): string => (u ?? '').trim().toUpperCase();

function ehLinhaUnidadeBase(item: ItemTabelaPreco, unidadeBaseConhecida?: string): boolean {
  const u = unidadeNormalizada(item.unit);
  if (u === '') return true;
  if (unidadeBaseConhecida) return u === unidadeNormalizada(unidadeBaseConhecida);
  return u === 'UN';
}

export function precosDoCliente(e: EntradaPrecosCliente): PrecosClienteSaida {
  const ids = [...new Set(e.produtoIds)];
  if (!e.verPreco) {
    return { tabela_preco_id: null, itens: ids.map((produto_id) => ({ produto_id, preco_cents: null, motivo_sem_preco: MOTIVO_PERFIL_SEM_PRECO })) };
  }
  if (e.tabelaId === null) {
    return { tabela_preco_id: null, itens: ids.map((produto_id) => ({ produto_id, preco_cents: null, motivo_sem_preco: MENSAGEM_SEM_PRECO_CLIENTE })) };
  }
  const tabelaId = e.tabelaId;
  const quando = dataDoPreco(e.em, e.agora);
  const itensDaTabela = e.itens.filter((i) => i.price_table_id === e.tabelaId);
  const hoje = dataCivilNoFuso(quando, e.fuso);
  return {
    tabela_preco_id: e.tabelaId,
    ...(e.filial ? { filial_id: e.filial.filialId, filial_origem: e.filial.origem } : {}),
    ...(e.tabelaNome ? { tabela_preco_nome: e.tabelaNome } : {}),
    itens: ids.map((produto_id) => {
      const unidadeBase = e.unidadesBase?.get(produto_id);
      const itensProduto = itensDaTabela.filter((i) => i.product_id === produto_id);
      const itensBase = itensProduto.filter((i) => ehLinhaUnidadeBase(i, unidadeBase));
      let p = precoVisivel(produto_id, itensBase, [], { agora: quando, tabela_cliente_id: e.tabelaId });
      let usouFallbackUn = false;
      if ((!p.sellable || p.price_cents === null) && unidadeBase && unidadeNormalizada(unidadeBase) !== 'UN') {
        const itensUn = itensProduto.filter((i) => unidadeNormalizada(i.unit) === 'UN');
        if (itensUn.length > 0) {
          const pUn = precoVisivel(produto_id, itensUn, [], { agora: quando, tabela_cliente_id: e.tabelaId });
          if (pUn.sellable && pUn.price_cents !== null) {
            p = pUn;
            usouFallbackUn = true;
          }
        }
      }
      if (p.sellable && p.price_cents !== null) {
        // RN-VEN-23: só item vendável leva faixas, e só as vigentes (tabela do cliente vence a geral)
        const faixas = faixasDoProduto(e.faixas ?? [], { produtoId: produto_id, tabelaId, hoje, filialId: e.filial?.filialId ?? null });
        // RN-CAT-20 / RN-VEN-15: preços próprios vigentes de embalagens (ex.: Caixa Master CX/FD) acompanham em `embalagens`
        const ehBaseResolvida = (i: ItemTabelaPreco) => ehLinhaUnidadeBase(i, unidadeBase) || (usouFallbackUn && unidadeNormalizada(i.unit) === 'UN');
        const unidadesExtras = [...new Set(itensProduto.filter((i) => !ehBaseResolvida(i)).map((i) => unidadeNormalizada(i.unit)).filter(Boolean))].sort();
        const embalagens: { unidade: string; preco_cents: number }[] = [];
        for (const u of unidadesExtras) {
          const pu = precoVisivel(
            produto_id,
            itensProduto.filter((i) => unidadeNormalizada(i.unit) === u),
            [],
            { agora: quando, tabela_cliente_id: e.tabelaId },
          );
          if (pu.sellable && pu.price_cents !== null) embalagens.push({ unidade: u, preco_cents: pu.price_cents });
        }
        return {
          produto_id,
          preco_cents: p.price_cents,
          motivo_sem_preco: null,
          ...(embalagens.length > 0 ? { embalagens } : {}),
          ...(faixas.length > 0 ? { faixas } : {}),
        };
      }
      return { produto_id, preco_cents: null, motivo_sem_preco: p.notice ?? MENSAGEM_SEM_PRECO_CLIENTE };
    }),
  };
}
