/** O mesmo cálculo do Novo pedido, sem desconto ou acréscimo sugerido pelo modelo. */
import { exigirQuantidade } from './quantidade';
import { medidaDaFaixa, precoBaseDoItem, type FaixaEscalonada } from './preco-item';
import { percentualAjusteParaBp, precoDoItem } from './preco-pedido';

export interface TabelaOrcamentoIa {
  readonly unidade_base: string;
  readonly caixa_master_unidade: string | null;
  readonly caixa_master_fator: number | null;
  readonly preco_unitario_cents: number;
  readonly preco_caixa_master_cents?: number | null;
  readonly faixas?: readonly FaixaEscalonada[];
}

export function precoOrcamentoIa(
  produto: TabelaOrcamentoIa, unidade: string, quantidade: number, percentualPrazo?: number,
) {
  const u = unidade.trim().toUpperCase();
  const caixa = produto.caixa_master_unidade?.trim().toUpperCase();
  const fator = u === produto.unidade_base.trim().toUpperCase() ? 1 :
    u === caixa && (produto.caixa_master_fator ?? 0) > 1 ? produto.caixa_master_fator! : 0;
  const tabela = produto.preco_unitario_cents;
  try {
    exigirQuantidade({ quantidade, unidade: u, fator });
  } catch {
    return null;
  }
  if (!Number.isSafeInteger(fator) || fator <= 0 ||
    !Number.isSafeInteger(tabela) || tabela <= 0 || !Number.isSafeInteger(tabela * fator * 20_000)) return null;
  const base = precoBaseDoItem({ preco_tabela_unidade_cents: tabela, faixas: produto.faixas,
    medida: medidaDaFaixa(u, fator), fator, quantidade });
  const proprio = fator > 1 ? produto.preco_caixa_master_cents : null;
  if (proprio != null && (!Number.isSafeInteger(proprio * 20_000) || proprio <= 0)) return null;
  try {
    const preco = precoDoItem({
      preco_tabela_unidade_cents: base.base_unidade_cents,
      preco_proprio_embalagem_cents: proprio != null && (!base.faixa || proprio <= base.base_medida_cents) ? proprio : null,
      quantidade, fator, desconto_pct: 0, acrescimo_pct: 0, percentual_ajuste_bp: percentualAjusteParaBp(percentualPrazo),
    });
    if (!Number.isSafeInteger(preco.total_cents) || preco.total_cents <= 0) return null;
    return { fator, quantidadeBase: preco.quantidade_base, precoEmbalagemCents: preco.preco_unitario_cents, subtotalCents: preco.total_cents };
  } catch (erro) {
    if (erro instanceof RangeError) return null;
    throw erro;
  }
}
