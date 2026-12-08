/**
 * APP-UI-03 (Campo → Catálogo → Adicionar ao orçamento): folha modal registrada no slot `produto.acoes`
 * (`AcaoProduto.Folha`, contrato `@macuxi/catalogo/contracts`), aberta diretamente sobre a grade ou ficha do Catálogo
 * preservando produto, cliente, busca, filtros e posição de rolagem.
 *
 * Regras aplicadas:
 * - Usa `Folha` de `@macuxi/ui/mobile` com `evitarTeclado` e `rodapeFixo` (Regra F12: botões sempre embaixo e juntos);
 * - Ordena e destaca os orçamentos abertos compatíveis com `clienteId` quando o Catálogo está em contexto de cliente;
 * - Trata estado vazio sem orçamento aberto com mensagem clara e fechamento limpo;
 * - Idempotência estrita contra toques duplos rápidos: trava síncrona `useRef` + estado `ocupado` no botão garantem que
 *   toques repetidos no mesmo orçamento/produto jamais adicionem o item duas vezes;
 * - Ao confirmar, chama `aoConcluir(mensagem)` (fecha a folha e exibe `AvisoRodape` no Catálogo).
 */
import type { PropsFolhaAcaoProduto } from '@macuxi/catalogo/contracts';
import { localIsoDate } from '@macuxi/comum/fuso';
import { Botao, colors, EstadoVazio, Folha, fonte, Icon, Loading, Pressionavel, radius, RotuloSecao, Selo } from '@macuxi/ui/mobile';
import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { dataDaValidade } from '../../domain/orcamento';
import {
  organizarOrcamentosParaProduto,
  TEXTO_SEM_ORCAMENTO_EM_ABERTO,
  type OrcamentoParaEscolha,
} from '../../domain/orcamento-em-aberto';
import { errorMessage } from '../lib/erros';
import { useVendedor } from '../state/use-vendedor';

const APOIO_SEM_ORCAMENTO = 'Crie um orçamento na aba Pedidos ou na ficha do cliente para adicionar itens pelo catálogo.';

export function FolhaAdicionarAoOrcamento({
  produtoId,
  produtoNome,
  clienteId = null,
  contexto,
  aoFechar,
  aoConcluir,
}: PropsFolhaAcaoProduto) {
  const app = useVendedor();
  const organizados = useMemo(
    () => organizarOrcamentosParaProduto(app.orcamentosParaAdicionar, clienteId ?? contexto?.clienteId ?? null),
    [app.orcamentosParaAdicionar, clienteId, contexto?.clienteId],
  );
  const [selecionadoId, setSelecionadoId] = useState<string | null>(() => organizados.selecaoInicialId);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  // Trava síncrona de idempotência: bloqueia toques duplos no mesmo frame/tick antes mesmo do re-render de `ocupado`.
  const travaEnvioRef = useRef(false);

  // Mantém a seleção válida quando os dados do aparelho terminam de carregar ou mudam.
  useEffect(() => {
    setSelecionadoId((atual) => {
      if (atual && organizados.ordenados.some((o) => o.id === atual)) return atual;
      return organizados.selecaoInicialId;
    });
  }, [organizados.ordenados, organizados.selecaoInicialId]);

  const fecharSeguro = () => {
    if (travaEnvioRef.current) return;
    aoFechar();
  };

  const confirmar = async () => {
    if (travaEnvioRef.current || !selecionadoId || !produtoId) return;
    travaEnvioRef.current = true;
    setOcupado(true);
    setErro(null);
    try {
      const mensagem = await app.adicionarProdutoAoOrcamento(selecionadoId, produtoId);
      aoConcluir(mensagem);
    } catch (e) {
      setErro(errorMessage(e));
      travaEnvioRef.current = false;
      setOcupado(false);
    }
  };

  const temOrcamentos = app.carregado && organizados.ordenados.length > 0;
  const sku = contexto?.sku?.trim() || null;

  const renderLista = (itens: readonly OrcamentoParaEscolha[], testID: string, destaqueCliente: boolean) => (
    <View style={s.cartao} testID={testID}>
      {itens.map((o, i) => {
        const detalhe = [o.numero ? `Nº ${o.numero}` : 'No aparelho', dataDaValidade(localIsoDate(o.criado_em, app.tz), true)]
          .filter(Boolean)
          .join(' · ');
        const selecionado = selecionadoId === o.id;
        return (
          <Pressionavel
            key={o.id}
            testID={`orcamento-${o.numero || o.id}`}
            accessibilityRole="radio"
            accessibilityState={{ selected: selecionado, disabled: ocupado }}
            accessibilityLabel={`${o.cliente_nome || 'Cliente'}, ${detalhe}${destaqueCliente ? ', cliente atual' : ''}`}
            disabled={ocupado}
            onPress={() => {
              if (travaEnvioRef.current) return;
              setErro(null);
              setSelecionadoId(o.id);
            }}
            style={[s.linha, i > 0 && s.traco, selecionado && s.linhaSelecionada, ocupado && !selecionado && s.apagada]}
          >
            <View style={s.linhaConteudo}>
              <View style={s.linhaTopo}>
                <Text style={s.cliente} numberOfLines={1}>
                  {o.cliente_nome || 'Cliente'}
                </Text>
                {destaqueCliente ? <Selo texto="Cliente atual" tom="neutro" tamanho="p" pilula /> : null}
              </View>
              <Text style={s.detalhe}>{detalhe}</Text>
            </View>
            <View style={[s.marcador, selecionado && s.marcadorAtivo]} testID={selecionado ? `orcamento-selecionado-${o.numero || o.id}` : undefined}>
              {selecionado ? <Icon name="check" size={14} color={colors.surface} strokeWidth={2.6} /> : null}
            </View>
          </Pressionavel>
        );
      })}
    </View>
  );

  // Regra F12: botões sempre embaixo e juntos; ação principal à esquerda e Fechar à direita.
  const rodapeBotoes = temOrcamentos ? (
    <View style={s.rodape} testID="adicionar-ao-orcamento-rodape">
      <View style={{ flex: 1 }}>
        <Botao
          testID="adicionar-ao-orcamento-confirmar"
          nivel="principal"
          alto
          rotulo={ocupado ? 'Adicionando…' : 'Adicionar'}
          ocupado={ocupado}
          desligado={!selecionadoId || ocupado}
          onPress={() => void confirmar()}
        />
      </View>
      <Botao
        testID="adicionar-ao-orcamento-cancelar"
        rotulo="Fechar"
        alto
        desligado={ocupado}
        onPress={fecharSeguro}
      />
    </View>
  ) : (
    <View style={s.rodape} testID="adicionar-ao-orcamento-rodape">
      <View style={{ flex: 1 }}>
        <Botao
          testID="adicionar-ao-orcamento-cancelar"
          rotulo="Fechar"
          alto
          onPress={fecharSeguro}
        />
      </View>
    </View>
  );

  return (
    <Folha
      visivel
      onFechar={fecharSeguro}
      onVoltar={fecharSeguro}
      rotuloFechar="Fechar adicionar ao orçamento"
      titulo="Adicionar ao orçamento"
      fechar={{ rotulo: 'Fechar', testID: 'adicionar-ao-orcamento-fechar' }}
      evitarTeclado
      rodapeFixo={rodapeBotoes}
      testID="folha-adicionar-ao-orcamento"
    >
      {produtoNome ? (
        <View style={s.produtoBox} testID="adicionar-ao-orcamento-produto">
          <Text style={s.produto} numberOfLines={2}>
            {produtoNome}
          </Text>
          {sku ? <Text style={s.sku}>{`Cód. ${sku}`}</Text> : null}
        </View>
      ) : null}

      {erro ? (
        <View style={s.caixaErro} testID="adicionar-ao-orcamento-erro">
          <Text style={s.erro} accessibilityRole="alert">
            {erro}
          </Text>
        </View>
      ) : null}

      {!app.carregado ? (
        <Loading />
      ) : organizados.ordenados.length === 0 ? (
        <EstadoVazio
          testID="adicionar-ao-orcamento-vazio"
          icone="clipboard"
          titulo={TEXTO_SEM_ORCAMENTO_EM_ABERTO}
          texto={APOIO_SEM_ORCAMENTO}
        />
      ) : (
        <View style={s.listas} testID="adicionar-ao-orcamento-lista">
          {organizados.compativeis.length > 0 ? (
            <View style={s.secao} testID="adicionar-ao-orcamento-compativeis">
              <RotuloSecao texto="Deste cliente" />
              {renderLista(organizados.compativeis, 'adicionar-ao-orcamento-lista-cliente', true)}
            </View>
          ) : null}
          {organizados.outros.length > 0 ? (
            <View style={s.secao} testID="adicionar-ao-orcamento-outros">
              {organizados.compativeis.length > 0 ? <RotuloSecao texto="Outros orçamentos" /> : null}
              {renderLista(organizados.outros, 'adicionar-ao-orcamento-lista-outros', false)}
            </View>
          ) : null}
        </View>
      )}
    </Folha>
  );
}

const s = StyleSheet.create({
  produtoBox: {
    backgroundColor: colors.ground,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 2,
  },
  produto: { ...fonte.semibold, fontSize: 14, color: colors.ink },
  sku: { ...fonte.body, fontSize: 12, color: colors.ink2, fontVariant: ['tabular-nums'] },
  caixaErro: {
    backgroundColor: colors.dangerBg,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  erro: { ...fonte.body, fontSize: 13, color: colors.danger },
  listas: { gap: 12 },
  secao: { gap: 6 },
  cartao: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.lg,
    overflow: 'hidden',
  },
  linha: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 64,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  linhaConteudo: { flex: 1, minWidth: 0, gap: 3 },
  linhaTopo: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  linhaSelecionada: { backgroundColor: colors.accentSoft },
  traco: { borderTopWidth: 1, borderTopColor: colors.lineSoft },
  apagada: { opacity: 0.5 },
  cliente: { flexShrink: 1, ...fonte.semibold, fontSize: 15, color: colors.ink },
  detalhe: { ...fonte.body, fontSize: 13, color: colors.ink2, fontVariant: ['tabular-nums'] },
  marcador: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    borderColor: colors.lineStrong,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  marcadorAtivo: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  rodape: { flexDirection: 'row', gap: 8, alignItems: 'center' },
});
