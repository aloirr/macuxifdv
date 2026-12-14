/**
 * Folha inicial de "Novo pedido" na aba Pedidos (Mobile App Campo/Gestão):
 * exige Cliente (carteira autorizada) + Forma de pagamento + Prazo (RN-VEN-24/25)
 * e, ao confirmar, abre NewOrderScreen posicionado diretamente na aba Itens.
 * Usa `Folha` com `evitarTeclado` e `rodapeFixo` (botões sempre embaixo e juntos).
 */
import type { CustomerSummary } from '@macuxi/core/contracts';
import { Botao, colors, Folha, radius } from '@macuxi/ui/mobile';
import { useState } from 'react';
import { Keyboard, StyleSheet, Text, View } from 'react-native';

import type { FormaDePagamento, PrazoDePagamento } from '../../domain/pagamento';
import { errorMessage } from '../lib/erros';
import type { LimitesDoCliente } from '../lib/pagamento-pedido';
import { irParaNovoPedido } from '../rotas';
import {
  resolverResumoPagamento,
  SeletorClientePagamento,
  type EscolhaClientePagamento,
} from './seletor-cliente-pagamento';

export interface PropsFolhaNovoPedidoInicial {
  visivel: boolean;
  clientes: CustomerSummary[];
  formas: readonly FormaDePagamento[];
  prazos: readonly PrazoDePagamento[];
  limitesDe: (clienteId: string) => LimitesDoCliente;
  emNome?: boolean;
  onFechar: () => void;
  onConfirmar: (escolha: EscolhaClientePagamento) => Promise<void> | void;
  /** APP-UI-02: quando fornecido (ex.: OrdersScreen), abre o editor modal 4 abas sobre a lista em vez de navegar. */
  onAbrirEditor?: (params: { customerId: string; emNome?: boolean }) => void;
}

export function FolhaNovoPedidoInicial({
  visivel,
  clientes,
  formas,
  prazos,
  limitesDe,
  emNome = false,
  onFechar,
  onConfirmar,
  onAbrirEditor,
}: PropsFolhaNovoPedidoInicial) {
  const [cliente, setCliente] = useState<CustomerSummary | null>(null);
  const [formaPagamentoId, setFormaPagamentoId] = useState<string | null>(null);
  const [prazoPagamentoId, setPrazoPagamentoId] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const exigePagamento = formas.length > 0;
  const pronto = Boolean(cliente && (!exigePagamento || (formaPagamentoId && prazoPagamentoId)));

  const limparEFechar = () => {
    Keyboard.dismiss();
    setCliente(null);
    setFormaPagamentoId(null);
    setPrazoPagamentoId(null);
    setErro(null);
    onFechar();
  };

  const confirmar = async () => {
    if (!cliente) {
      setErro('Selecione um cliente da carteira.');
      return;
    }
    if (exigePagamento && (!formaPagamentoId || !prazoPagamentoId)) {
      setErro('Escolha a forma de pagamento e o prazo permitidos para este cliente.');
      return;
    }
    Keyboard.dismiss();
    setSalvando(true);
    setErro(null);
    try {
      const { paymentTerms, prazoPercentualAjuste } = resolverResumoPagamento(
        formas,
        prazos,
        formaPagamentoId,
        prazoPagamentoId,
      );
      await onConfirmar({
        cliente,
        formaPagamentoId,
        prazoPagamentoId,
        prazoPercentualAjuste,
        paymentTerms,
      });
      const clienteIdConfirmado = cliente.id;
      const paramsEditor = {
        customerId: clienteIdConfirmado,
        ...(emNome ? { emNome: true } : {}),
      };
      limparEFechar();
      if (onAbrirEditor) onAbrirEditor(paramsEditor);
      else irParaNovoPedido(paramsEditor);
    } catch (e) {
      setErro(errorMessage(e));
    } finally {
      setSalvando(false);
    }
  };

  const rodapeBotoes = (
    <View style={s.rodape} testID="novo-pedido-inicial-rodape">
      <Botao
        testID="novo-pedido-inicial-continuar"
        nivel="principal"
        alto
        quebrarLinha
        style={s.principal}
        rotulo={salvando ? 'Abrindo…' : 'Continuar para itens'}
        ocupado={salvando}
        desligado={!pronto || salvando}
        onPress={() => void confirmar()}
      />
      <Botao
        testID="novo-pedido-inicial-cancelar"
        rotulo="Fechar"
        alto
        quebrarLinha
        style={s.secundario}
        desligado={salvando}
        onPress={limparEFechar}
      />
    </View>
  );

  return (
    <Folha
      visivel={visivel}
      onFechar={limparEFechar}
      rotuloFechar="Fechar novo pedido"
      titulo="Novo pedido"
      evitarTeclado
      rodapeFixo={rodapeBotoes}
      testID="novo-pedido-inicial-sheet"
    >
      {erro ? (
        <View style={s.caixaErro} testID="novo-pedido-inicial-erro">
          <Text style={s.textoErro}>{erro}</Text>
        </View>
      ) : null}

      <SeletorClientePagamento
        preferirAcima
        clientes={clientes}
        formas={formas}
        prazos={prazos}
        limitesDe={limitesDe}
        clienteId={cliente?.id ?? null}
        formaPagamentoId={formaPagamentoId}
        prazoPagamentoId={prazoPagamentoId}
        onMudarCliente={(c, padrao) => {
          setCliente(c);
          setFormaPagamentoId(padrao.formaId);
          setPrazoPagamentoId(padrao.prazoId);
          setErro(null);
        }}
        onMudarForma={(fId, pId) => {
          setFormaPagamentoId(fId);
          setPrazoPagamentoId(pId);
          setErro(null);
        }}
        onMudarPrazo={(pId) => {
          setPrazoPagamentoId(pId);
          setErro(null);
        }}
        prefixoTestID="novo-pedido-inicial"
      />
    </Folha>
  );
}

const s = StyleSheet.create({
  // O tamanho natural de cada rótulo define quando a dupla deixa de caber na mesma linha.
  rodape: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  principal: { flexGrow: 2, flexShrink: 1 },
  secundario: { flexGrow: 1, flexShrink: 1 },
  caixaErro: {
    backgroundColor: colors.dangerBg,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  textoErro: { fontSize: 12, color: colors.danger },
});
