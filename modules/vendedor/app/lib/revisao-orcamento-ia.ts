import type { RascunhoOrcamentoIaResposta } from '@macuxi/platform-sdk';
import { chaveDaLinhaIa, converterRascunhoIaParaLinhasLocais } from '../../domain/assistente-ia';
import { calcularPedido, type EntradaCalculo } from './novo-pedido';
import type { TabelaDePrecos } from './repositorio';

export const AVISO_TABELA_IA = 'Sincronize a tabela do cliente e tente abrir a revisão novamente.';

/** RN-IA-11 e RN-VEN-15/23/43: confira a medida vendida e o total antes da primeira gravação no aparelho. */
export function linhasConferidasDaPreviaIa(
  previa: Pick<RascunhoOrcamentoIaResposta, 'itens' | 'subtotal_tabela_cents' | 'descontos_cents' | 'total_cents'>,
  tabela: TabelaDePrecos,
  contexto: Pick<EntradaCalculo, 'unidades' | 'politica' | 'vendedor_id' | 'percentual_ajuste_bp'>,
): Record<string, number> {
  if (!tabela.precos_embalagens && previa.itens.some((i) => i.fator_embalagem > 1)) throw new Error(AVISO_TABELA_IA);
  const lines = converterRascunhoIaParaLinhasLocais(previa);
  const calculo = calcularPedido({
    ...contexto, catalogo: tabela.items, faixas: tabela.faixas, precos_embalagens: tabela.precos_embalagens,
    lines, ajustes: {}, desconto_pct: 0, acrescimo_pct: 0,
  });
  const porChave = new Map(calculo.linhas.map((linha) => [linha.chave, linha]));
  if (!previa.itens.length || porChave.size !== previa.itens.length || calculo.erros.length ||
      !Number.isSafeInteger(previa.total_cents) || calculo.total_tabela_cents !== previa.subtotal_tabela_cents ||
      calculo.descontos_cents !== previa.descontos_cents || calculo.total_cents !== previa.total_cents ||
      previa.itens.some((item) => {
        const linha = porChave.get(chaveDaLinhaIa(item.product_id, item.unidade, item.fator_embalagem > 1));
        return !linha || linha.unidade_sigla !== item.unidade || linha.fator !== item.fator_embalagem ||
          linha.quantity !== item.quantidade || linha.quantidade_base !== item.quantidade_base ||
          linha.preco_tabela_cents !== item.preco_embalagem_cents || linha.total_cents !== item.subtotal_cents;
      })) {
    throw new Error('Os itens ou preços da prévia diferem da tabela do aparelho. Sincronize e confira o orçamento.');
  }
  return lines;
}
