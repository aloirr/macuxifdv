/**
 * Regra de negócio pura da Tabela de Preços por Produto + Unidade e Fallback Automático da Caixa Master
 * (RN-CAT-20 / RN-VEN-15 — Frente B, paridade 1:1 FDV = Macuxi ERP).
 *
 * - Cada produto pode ter 2 preços cadastrados por tabela e filial: unidade base (ex.: UN, L, KG, BALDE) e
 *   Caixa Master (ex.: CX, FD, CAIXA, FARDO).
 * - Se não houver preço próprio cadastrado para a Caixa Master na tabela de preços, o preço calculado
 *   automaticamente é `Math.round(preco_unidade_base_centavos * caixa_master_quantidade)`.
 */
import { compararPtBr } from '@macuxi/comum/ordem';

export interface ProdutoParaTabelaPreco {
  id: string;
  sku: string;
  nome: string;
  unidade: string;
  caixa_master_unidade?: string | null;
  caixa_master_quantidade?: number | null;
}

export interface PrecoCadastradoItem {
  produto_id: string;
  unidade?: string | null;
  preco_cents: number;
  vigencia_inicio: string | null;
  vigencia_fim: string | null;
}

export interface LinhaTabelaPrecoResolvida {
  produto_id: string;
  sku: string;
  nome: string;
  unidade: string;
  quantidade_embalagem: number;
  preco_cents: number;
  eh_caixa_master: boolean;
  tem_preco_proprio: boolean;
  vigencia_inicio: string | null;
  vigencia_fim: string | null;
}

/** Normaliza a sigla da unidade de preço (ex.: " cx " -> "CX"). */
export function normalizarUnidadePreco(unidade: string | null | undefined, fallback = 'UN'): string {
  const u = (unidade ?? '').trim().toUpperCase();
  if (u !== '') return u;
  const fb = fallback.trim().toUpperCase();
  return fb !== '' ? fb : 'UN';
}

/**
 * RN-CAT-20 / RN-VEN-15: fallback automático do preço da Caixa Master quando não há preço próprio cadastrado.
 * Fórmula canônica: `Math.round(preco_unidade_base_centavos * caixa_master_quantidade)`.
 */
export function calcularPrecoCaixaMasterAutomatico(
  precoUnidadeBaseCents: number,
  caixaMasterQuantidade: number,
): number {
  if (!Number.isInteger(precoUnidadeBaseCents) || precoUnidadeBaseCents <= 0) {
    throw new RangeError('RN-CAT-20: preço da unidade base deve ser inteiro positivo em centavos.');
  }
  if (!Number.isFinite(caixaMasterQuantidade) || caixaMasterQuantidade <= 0) {
    throw new RangeError('RN-CAT-20: quantidade da Caixa Master deve ser maior que zero.');
  }
  return Math.round(precoUnidadeBaseCents * caixaMasterQuantidade);
}

/**
 * RN-CAT-20 / RN-VEN-15: resolve o preço efetivo de uma unidade de venda na tabela.
 * - Preço próprio cadastrado para a unidade vence sempre.
 * - Sem preço próprio para a Caixa Master, aplica o fallback automático `Math.round(base * caixa_master_quantidade)`.
 */
export function resolverPrecoUnidadeNaTabela(entrada: {
  precoBaseCents: number | null;
  precoProprioUnidadeCents: number | null;
  ehCaixaMaster: boolean;
  caixaMasterQuantidade: number | null | undefined;
}): { preco_cents: number; tem_preco_proprio: boolean } | null {
  if (entrada.precoProprioUnidadeCents != null && entrada.precoProprioUnidadeCents > 0) {
    return { preco_cents: entrada.precoProprioUnidadeCents, tem_preco_proprio: true };
  }
  if (
    entrada.ehCaixaMaster &&
    entrada.precoBaseCents != null &&
    entrada.precoBaseCents > 0 &&
    entrada.caixaMasterQuantidade != null &&
    entrada.caixaMasterQuantidade > 0
  ) {
    return {
      preco_cents: calcularPrecoCaixaMasterAutomatico(entrada.precoBaseCents, entrada.caixaMasterQuantidade),
      tem_preco_proprio: false,
    };
  }
  if (!entrada.ehCaixaMaster && entrada.precoBaseCents != null && entrada.precoBaseCents > 0) {
    return { preco_cents: entrada.precoBaseCents, tem_preco_proprio: true };
  }
  return null;
}

/**
 * RN-CAT-20 / RN-VEN-15: monta as linhas da Tabela de Preços por Produto + Unidade.
 * - Para cada produto com preço na tabela, emite a linha da Unidade Base (`quantidade_embalagem = 1`);
 * - Quando o produto possui Caixa Master configurada (`caixa_master_unidade` e `caixa_master_quantidade > 0`),
 *   emite também a linha da Caixa Master: com preço próprio se cadastrado ou com cálculo automático (`base * qtd`).
 */
export function montarLinhasTabelaPreco(
  produtos: readonly ProdutoParaTabelaPreco[],
  precos: readonly PrecoCadastradoItem[],
): LinhaTabelaPrecoResolvida[] {
  const porId = new Map(produtos.map((p) => [p.id, p]));
  const agrupado = new Map<string, PrecoCadastradoItem[]>();
  for (const item of precos) {
    const lista = agrupado.get(item.produto_id) ?? [];
    lista.push(item);
    agrupado.set(item.produto_id, lista);
  }

  const linhas: LinhaTabelaPrecoResolvida[] = [];
  for (const [produtoId, itens] of agrupado.entries()) {
    const prod = porId.get(produtoId);
    const sku = prod?.sku ?? '';
    const nome = prod?.nome ?? '';
    const unidadeBase = normalizarUnidadePreco(prod?.unidade, 'UN');
    const cxUnidadeBruta = prod?.caixa_master_unidade?.trim().toUpperCase() || null;
    const cxQtd = prod?.caixa_master_quantidade != null && prod.caixa_master_quantidade > 0 ? prod.caixa_master_quantidade : null;
    const temCaixaMaster = cxUnidadeBruta !== null && cxQtd !== null && cxUnidadeBruta !== unidadeBase;

    // Acha o registro da unidade base (unidade igual à base do produto, ou legado null/vazio)
    const itemBase =
      itens.find((i) => !i.unidade || i.unidade.trim() === '' || i.unidade.trim().toUpperCase() === unidadeBase) ??
      (!temCaixaMaster ? itens[0] : undefined);

    if (itemBase) {
      linhas.push({
        produto_id: produtoId,
        sku,
        nome,
        unidade: unidadeBase,
        quantidade_embalagem: 1,
        preco_cents: itemBase.preco_cents,
        eh_caixa_master: false,
        tem_preco_proprio: true,
        vigencia_inicio: itemBase.vigencia_inicio,
        vigencia_fim: itemBase.vigencia_fim,
      });
    }

    if (temCaixaMaster && cxUnidadeBruta && cxQtd) {
      const itemCx = itens.find((i) => i.unidade && i.unidade.trim().toUpperCase() === cxUnidadeBruta);
      const resolvido = resolverPrecoUnidadeNaTabela({
        precoBaseCents: itemBase?.preco_cents ?? null,
        precoProprioUnidadeCents: itemCx?.preco_cents ?? null,
        ehCaixaMaster: true,
        caixaMasterQuantidade: cxQtd,
      });
      if (resolvido) {
        linhas.push({
          produto_id: produtoId,
          sku,
          nome,
          unidade: cxUnidadeBruta,
          quantidade_embalagem: cxQtd,
          preco_cents: resolvido.preco_cents,
          eh_caixa_master: true,
          tem_preco_proprio: resolvido.tem_preco_proprio,
          vigencia_inicio: itemCx?.vigencia_inicio ?? itemBase?.vigencia_inicio ?? null,
          vigencia_fim: itemCx?.vigencia_fim ?? itemBase?.vigencia_fim ?? null,
        });
      }
    }

    // Eventuais outras unidades cadastradas explicitamente na tabela que não sejam base nem caixa master
    for (const item of itens) {
      const u = item.unidade?.trim().toUpperCase();
      if (!u) continue;
      if (item === itemBase) continue;
      if (temCaixaMaster && u === cxUnidadeBruta) continue;
      linhas.push({
        produto_id: produtoId,
        sku,
        nome,
        unidade: u,
        quantidade_embalagem: 1,
        preco_cents: item.preco_cents,
        eh_caixa_master: true,
        tem_preco_proprio: true,
        vigencia_inicio: item.vigencia_inicio,
        vigencia_fim: item.vigencia_fim,
      });
    }
  }

  return linhas.sort(
    (a, b) =>
      compararPtBr(a.nome, b.nome) ||
      a.produto_id.localeCompare(b.produto_id) ||
      Number(a.eh_caixa_master) - Number(b.eh_caixa_master) ||
      compararPtBr(a.unidade, b.unidade),
  );
}
