/**
 * T-0150 (spec docs/design/pedido-v4.md §1 e §2): tabelas do detalhe do pedido/orçamento e do Resumo do Novo pedido.
 *  - `TabelaDeItens`: adaptador da `TabelaDados` do kit; o Código tem largura pelo conteúdo (`larguraDoCodigo`, 48 a 96 dp);
 *  - Pagamento/Entrega (Cliente, Venda) usam a `TabelaRotuloValor` do kit (`TABELA_DO_PEDIDO`);
 *  - `CartaoDeTotais`: Tabela · linha líquida (% sobre a tabela) · Total. Sem texto de regra: tudo vem de funções puras.
 * Números em fonte do sistema com algarismos tabulares.
 */
import { Balao, BotaoEditar, CelulaTexto, colors, fonte, TabelaDados, type ColunaTabela, type LinhaTabela } from '@macuxi/ui/mobile';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { ROTULO_VALOR_FINAL } from '../../domain/apresentacao-totais';

import type { LinhaDeItemEmTabela } from '../lib/detalhe-pedido';
import { identificacaoDaLinha, larguraDoCodigo, medidasDosItens } from '../lib/tabela-itens';

/** RD-2378: medidas da `TabelaRotuloValor` no pedido (Cliente, Venda, Pagamento, Entrega), num lugar só. */
export const TABELA_DO_PEDIDO = { larguraRotulo: 92, alinharValor: 'esq' } as const;

/**
 * T-0165 (docs/design/pedido-v4.md §5.4): Código · Emb. · Qtd · Valor tabela · Desc./Acrésc. · Total, sobre a `TabelaDados` do kit
 * (RD-2370). O código é link: o toque abre o balão com "nome - marca". `aoTocarLinha` (Resumo) abre a folha do item pela linha e pelo lápis.
 */
export function TabelaDeItens({ itens, testID = 'tabela-itens', aoTocarLinha }: { itens: ReadonlyArray<LinhaDeItemEmTabela & { key: string }>; testID?: string; aoTocarLinha?: (key: string) => void }) {
  const { width, fontScale } = useWindowDimensions();
  const maiorValor = itens.reduce((maior, item) => Math.max(maior, item.valorTabela.length, item.total.length, item.qtd.length), 0);
  const { larguraCodigo, compacta, empilhada: semEspaco } = medidasDosItens(width, fontScale, larguraDoCodigo(itens.map((l) => l.codigo)), Boolean(aoTocarLinha), maiorValor);
  const semCodigo = itens.some((item) => !item.codigo.trim());
  const empilhada = semEspaco || semCodigo;
  const valores: ColunaTabela[] = compacta ? [
    { id: 'qtd', titulo: 'Qtd\nEmb.', peso: 46, numerica: true },
    { id: 'tabela', titulo: 'Tabela\nAjuste', peso: 54, numerica: true },
  ] : [
    { id: 'emb', titulo: 'Emb.', peso: 30, numerica: true },
    { id: 'qtd', titulo: 'Qtd', peso: 26, numerica: true },
    { id: 'tabela', titulo: 'Valor tabela', peso: 48, numerica: true },
    { id: 'ajuste', titulo: 'Desc./ Acrésc.', peso: 40, numerica: true },
  ];
  const colunas: ColunaTabela[] = [
    ...(empilhada ? [{ id: 'codigo', titulo: semCodigo ? 'Item' : 'Código', peso: 1 }] : [
      { id: 'codigo', titulo: 'Código', largura: larguraCodigo },
      ...valores,
      { id: 'total', titulo: 'Total', peso: 54, numerica: true },
    ]),
    ...(aoTocarLinha ? [{ id: 'editar', titulo: '', largura: 32 }] : []),
  ];
  const linhas: LinhaTabela[] = itens.map((l, indice) => {
    const { valor, id, balao } = identificacaoDaLinha(l, indice);
    const leitura = balao ? `${valor}, ${balao}` : valor;
    return {
      tipo: 'linha',
      key: l.key,
      testID: `linha-${id}`,
      onPress: aoTocarLinha ? () => aoTocarLinha(l.key) : undefined,
      rotulo: `${leitura}, ${[l.emb, l.fator].filter(Boolean).join(' ')}, quantidade ${l.qtd}, valor de tabela ${l.valorTabela}, ajuste ${l.ajuste}, total ${l.total}${aoTocarLinha ? '. Toque para editar.' : ''}`,
      celulas: [
        <View key="codigo" style={s.codigo}>
          {balao ? (
            <Balao testID={`codigo-${id}`} texto={balao} rotuloAcessivel={leitura} tamanhoFonte={14}>
              <CelulaTexto principal={valor} mono sublinhado pequeno />
            </Balao>
          ) : (
            <CelulaTexto principal={valor} mono={Boolean(l.codigo)} testID={`codigo-${id}`} />
          )}
          {empilhada ? <ValoresDoItem item={l} /> : null}
        </View>,
        ...(empilhada ? [] : [
          ...(compacta ? [
            <CelulaTexto key="qtd" principal={l.qtd} segunda={[l.emb, l.fator].filter(Boolean).join(' ')} dir pequeno encolher />,
            <CelulaTexto key="tabela" principal={l.valorTabela} segunda={l.ajuste} dir pequeno encolher />,
          ] : [
            <CelulaTexto key="emb" principal={l.emb} segunda={l.fator} dir pequeno encolher />,
            <CelulaTexto key="qtd" principal={l.qtd} dir pequeno encolher />,
            <CelulaTexto key="tabela" principal={l.valorTabela} dir pequeno encolher />,
            <CelulaTexto key="ajuste" principal={l.ajuste} dir pequeno encolher mudo={l.ajuste === '0,0%'} />,
          ]),
          <CelulaTexto key="total" principal={l.total} dir encolher />,
        ]),
        ...(aoTocarLinha ? [<BotaoEditar key="editar" testID={`editar-${id}`} item={valor} tamanho="tabela" onPress={() => aoTocarLinha(l.key)} />] : []),
      ],
    };
  });
  return <TabelaDados colunas={colunas} linhas={linhas} testID={testID} />;
}

function ValoresDoItem({ item }: { item: LinhaDeItemEmTabela }) {
  return (
    <View style={s.valores}>
      <Text style={s.rotuloTot}>{[item.qtd, item.emb, item.fator].filter(Boolean).join(' ')}</Text>
      <Text style={s.rotuloTot}>Tabela {item.valorTabela}</Text>
      <Text style={s.rotuloTot}>Ajuste {item.ajuste}</Text>
      <Text style={s.valorItem}>Total {item.total}</Text>
    </View>
  );
}

/** §5.1: sem ajuste uma linha só, o "Valor final"; com ajuste, Valor de tabela, Desconto (%), Desconto (R$) e o Valor final. */
export function CartaoDeTotais({ linhas, total, testIDTotal }: { linhas: ReadonlyArray<{ id: string; rotulo: string; valor: string }>; total: string; testIDTotal?: string }) {
  return (
    <View style={s.cartao} testID="detalhe-total">
      {linhas.map((l, i) => (
        <View key={l.id} style={[s.linhaTot, i > 0 && s.traco]}>
          <Text style={s.rotuloTot}>{l.rotulo}</Text>
          <Text style={s.valorTot}>{l.valor}</Text>
        </View>
      ))}
      <View style={[s.linhaTot, linhas.length > 0 && s.tracoForte]}>
        <Text style={s.rotuloTotal}>{ROTULO_VALOR_FINAL}</Text>
        <Text style={s.valorTotal} testID={testIDTotal}>
          {total}
        </Text>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  codigo: { width: '100%' },
  valores: { gap: 4, paddingBottom: 6 },
  cartao: { backgroundColor: colors.surface, borderColor: colors.line, borderWidth: 1, borderRadius: 12, overflow: 'hidden' },
  traco: { borderTopWidth: 1, borderTopColor: colors.lineSoft },
  tracoForte: { borderTopWidth: 1, borderTopColor: colors.line },
  linhaTot: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 12, minHeight: 48 },
  rotuloTot: { ...fonte.body, fontSize: 14, color: colors.ink2 },
  valorItem: { ...fonte.semibold, fontSize: 16, color: colors.ink, fontVariant: ['tabular-nums'] },
  valorTot: { ...fonte.semibold, fontSize: 16, color: colors.ink, fontVariant: ['tabular-nums'], marginLeft: 'auto', textAlign: 'right', maxWidth: '100%' },
  rotuloTotal: { ...fonte.semibold, fontSize: 16, color: colors.ink },
  valorTotal: { ...fonte.semibold, fontSize: 22, color: colors.ink, fontVariant: ['tabular-nums'], marginLeft: 'auto', textAlign: 'right', maxWidth: '100%' },
});
