/**
 * RN-VEN-38 (T-0128): a folha de saída identifica o documento em edição e mantém as opções do domínio.
 */
import { FolhaSairDoFormulario } from '@macuxi/ui/mobile';

import { TEXTOS_DA_SAIDA, TITULO_SAIR_DO_PEDIDO, type OpcoesDaSaida, opcoesDaSaidaEdicao } from '../../domain/sair-do-pedido';

export function FolhaSaidaDoPedido({ visivel, opcoes, tipoEdicao, onAcao }: {
  visivel: boolean;
  opcoes: OpcoesDaSaida;
  tipoEdicao: 'pedido' | 'orcamento' | null;
  onAcao: (acao: 'salvar' | 'salvar_alternativo' | 'descartar' | 'continuar') => void;
}) {
  if (tipoEdicao) {
    const edicao = opcoesDaSaidaEdicao({ tipo: tipoEdicao });
    return (
      <FolhaSairDoFormulario
        visivel={visivel}
        titulo={tipoEdicao === 'orcamento' ? 'Sair do orçamento?' : TITULO_SAIR_DO_PEDIDO}
        salvar={{ ...edicao.salvar, testID: 'sair-salvar' }}
        descartar={{ ...edicao.descartar, testID: 'sair-descartar', confirmacao: edicao.confirmacao }}
        continuar={TEXTOS_DA_SAIDA.continuar}
        onAcao={onAcao}
        testID="folha-sair"
      />
    );
  }
  return (
    <FolhaSairDoFormulario
      visivel={visivel}
      titulo={TITULO_SAIR_DO_PEDIDO}
      salvar={opcoes.pedido ? { ...TEXTOS_DA_SAIDA.pedido, testID: 'sair-salvar' } : undefined}
      salvarAlternativo={opcoes.orcamento ? { ...TEXTOS_DA_SAIDA.orcamento, testID: 'sair-orcamento' } : undefined}
      descartar={{ ...TEXTOS_DA_SAIDA.descartar, testID: 'sair-descartar', confirmacao: TEXTOS_DA_SAIDA.confirmacao }}
      continuar={TEXTOS_DA_SAIDA.continuar}
      onAcao={onAcao}
      testID="folha-sair"
    />
  );
}
