/**
 * T-0148 e T-0165 (docs/design/pedido-v4.md §5.2): a folha do item, de baixo para cima. "Nome - marca" na linha do ✕, só o código embaixo,
 * Alertas do item, Embalagem (as do cadastro, da largura da Quantidade) com o ESTOQUE à direita (só o número, na embalagem marcada; laranja de
 * 1 a 9 com "Risco de ruptura"), Quantidade e Desc./Acrésc. lado a lado (sem o equivalente ao lado: o cartão já mostra), Totais fixos (mesma regra do Resumo: as quatro linhas desde a abertura, zeros sem ajuste) e o botão principal. Reaberto (T-0165, lápis Editar):
 * "Salvar alteração" e "Remover item" (texto vermelho). O estado é LOCAL: o pedido só recalcula ao confirmar; a prévia usa um cálculo de uma linha só.
 * Com alerta, o botão continua: o item entra e o pedido só sai como orçamento (RN-VEN-11, RN-VEN-20). RD-0177: o máximo não repete na área do item: borda no campo e "Máx. 10,0%" embaixo.
 */
import { formatBRL } from '@macuxi/comum';
import type { Product } from '@macuxi/catalogo/contracts';
import { quantidadeBase, totalDaLinhaCents } from '@macuxi/comum/quantidade';
import { ALVO_TOQUE, Botao, colors, fonte, Folha, Icon, Passo, Segmentado, type as t } from '@macuxi/ui/mobile';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { textoDoAlertaNoItem, textoDoMaximo } from '../../domain/alertas-pedido';
import { linhasDosTotais, ROTULO_VALOR_FINAL } from '../../domain/apresentacao-totais';
import type { AjusteGeral } from '../../domain/desconto-geral';
import { descontoMaximoDoItemPct, rotuloMedida } from '../../domain/preco-pedido';
import { formatarPrevisaoChegada, ordenarSimilaresEmEstoque, type DadosPrevisaoChegada, type SimilarCandidato } from '../../domain/similares-previsao';
import { nomeComMarca } from '../lib/detalhe-pedido';
import { propsDoPassoDaQuantidade, quantidadeAoTrocarMedida, quantidadeConfirmavel } from '../lib/quantidade-digitada';
import { alertasDoItem, chavesDoProduto, deslocamentoDaEmbalagem, estadoInicialDoItem, estoqueNaEmbalagem, larguraDasEmbalagens, numeroDoEstoque, riscoDeRuptura, ROTULOS_DO_POPUP, TEXTO_RISCO_DE_RUPTURA, type EstadoDoItem } from '../lib/item-popup';
import { alternarAplicacao, minimoDoProdutoNoPrazo, type Ajuste, type CalculoPedido, type ProdutoComMinimo, type UnidadeDaTela } from '../lib/novo-pedido';
import { AreaAlertas } from './area-alertas';
import { useAmbiente } from '@macuxi/platform-sdk/react';
import { AjusteDoItem } from './novo-pedido-itens';
import { CaixaAplicacao } from './novo-pedido';

export interface PropsFolhaDoItem {
  produto: Product;
  medidas: UnidadeDaTela[];
  lines: Record<string, number>;
  ajustes: Record<string, Ajuste>;
  /** cálculo de UMA linha (a do popup), sem o ajuste do pedido: a prévia dos totais do item */
  previa: (lines: Record<string, number>, ajustes: Record<string, Ajuste>) => CalculoPedido | null;
  /** o último Desc./Acrésc. geral aplicado: o item novo entra com ele */
  geral?: AjusteGeral | null;
  /** RN-VEN-43: % do prazo do pedido em bp (o máximo do item parte da tabela ajustada); ausente = 0 */
  percentualAjusteBp?: number;
  /** T-0245: previsão de chegada no estoque quando produto sem saldo */
  previsaoChegada?: DadosPrevisaoChegada | null;
  /** T-0245: produtos similares em estoque para troca direta */
  similares?: readonly SimilarCandidato[];
  onTrocarSimilar?: (similarProdutoId: string) => void;
  onConfirmar: (estado: Pick<EstadoDoItem, 'idx' | 'qtd' | 'ajuste'>) => void;
  onRemover: () => void;
  onFechar: () => void;
}

/** Base da quantidade do item (unidades base): sem float; quantidade e fator fracionários juntos não existem (RN-VEN-02 v3). */
function quantidadeBaseDoItem(qtd: number, fator: number): number {
  try {
    return quantidadeBase(qtd, fator);
  } catch {
    return qtd * fator;
  }
}

export function FolhaDoItem({ produto: p, medidas, lines, ajustes, previa, geral = null, percentualAjusteBp = 0, previsaoChegada = null, similares = [], onTrocarSimilar, onConfirmar, onRemover, onFechar }: PropsFolhaDoItem) {
  const ambiente = useAmbiente();
  const inicial = estadoInicialDoItem(p.id, medidas, lines, ajustes, geral);
  const [idx, setIdx] = useState(inicial.idx);
  const [qtd, setQtd] = useState(inicial.qtd);
  const [ajuste, setAjuste] = useState<Ajuste>(inicial.ajuste);
  const { fontScale } = useWindowDimensions();
  const embalagens = medidas.map((x, i) => ({
    id: String(i),
    rotulo: i === 0 ? x.unidade : rotuloMedida(x.unidade, x.fator),
    rotuloAcessivel: `Embalagem ${rotuloMedida(x.unidade, x.fator)}`,
    testID: `popup-item-embalagem-${x.unidade}`,
  }));
  const largura = larguraDasEmbalagens(embalagens.map((e) => e.rotulo), fontScale);
  const faixa = useRef<ScrollView>(null);
  const [janela, setJanela] = useState(0);
  useEffect(() => {
    if (!janela) return;
    const x = deslocamentoDaEmbalagem(idx, medidas.length, largura, janela);
    faixa.current?.scrollTo({ x, animated: false });
  }, [idx, medidas.length, largura, janela]);
  const medida = medidas[idx] ?? medidas[0]!;
  const chave = chavesDoProduto(p.id, medidas)[idx] ?? p.id;
  const calc = qtd > 0 ? previa({ [chave]: qtd }, { [chave]: ajuste }) : null;
  const linha = calc?.linhas[0] ?? null;
  const minimo = minimoDoProdutoNoPrazo(p as ProdutoComMinimo, percentualAjusteBp);
  const maximoPct = linha && minimo !== null ? descontoMaximoDoItemPct(linha.preco_tabela_cents, minimo * medida.fator) : null;
  const alertas = alertasDoItem({ erp_code: p.erp_code, unidade_base: p.unit, estoque_base: p.stock_total, quantidade_base: quantidadeBaseDoItem(qtd, medida.fator), acima_do_maximo: (calc?.acima_do_maximo.length ?? 0) > 0, maximo_pct: maximoPct });
  const acima = alertas.some((a) => a.tipo === 'maximo');
  const nome = `${p.description} ${rotuloMedida(medida.unidade, medida.fator)}`;
  const tabelaTotal = linha ? totalDaLinhaCents(linha.preco_tabela_cents, qtd) : 0;
  const linhasTot = linha ? linhasDosTotais({ subtotal_cents: tabelaTotal, total_cents: linha.total_cents }, { fixas: true }) : [];
  const estoque = estoqueNaEmbalagem(p.stock_total, medida.fator);
  const risco = riscoDeRuptura(estoque);
  const semEstoque = p.stock_total !== null && p.stock_total <= 0;
  const previsaoFormatada = semEstoque ? formatarPrevisaoChegada(previsaoChegada) : null;
  const similaresEmEstoque = semEstoque ? ordenarSimilaresEmEstoque(similares) : [];
  return (
    <Folha visivel onFechar={onFechar} rotuloFechar="Fechar" titulo={nomeComMarca(p.description, p.brand)} fechar={{ rotulo: 'Fechar', testID: 'popup-item-fechar' }} evitarTeclado testID="popup-item">
      <View style={{ gap: 12 }}>
        <Text style={s.sub} testID="popup-item-codigo">
          {p.erp_code}
        </Text>
        <AreaAlertas alertas={alertas.filter((a) => a.tipo !== 'maximo')} texto={textoDoAlertaNoItem} testID="popup-item-alertas" />
        {semEstoque ? (
          <View style={s.caixaSemEstoque} testID="popup-item-previsao">
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <View style={s.seloSemEstoque}>
                <Text style={s.seloSemEstoqueTexto}>Sem estoque</Text>
              </View>
              {previsaoFormatada ? <Text style={s.previsaoTitulo}>{previsaoFormatada.titulo}</Text> : null}
            </View>
            {previsaoFormatada?.subtitulo ? <Text style={s.previsaoSub}>{previsaoFormatada.subtitulo}</Text> : null}
          </View>
        ) : null}
        {similaresEmEstoque.length > 0 ? (
          <View style={s.caixaSimilares} testID="popup-item-similares">
            <Text style={s.rotulo}>PRODUTOS SIMILARES EM ESTOQUE</Text>
            {similaresEmEstoque.map((sim) => (
              <View key={sim.produto_id} style={s.linhaSimilar}>
                <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
                  <Text style={s.similarTitulo} numberOfLines={1}>
                    {`${sim.sku} · ${sim.nome}`}
                  </Text>
                  <Text style={s.similarSub}>
                    {`Saldo: ${sim.quantidade_base} ${sim.unidade}${sim.preco_cents !== null ? ` · ${formatBRL(sim.preco_cents)}` : ''}`}
                  </Text>
                </View>
                {onTrocarSimilar ? (
                  <Pressable
                    testID={`popup-item-trocar-${sim.produto_id}`}
                    accessibilityRole="button"
                    accessibilityLabel={`Trocar por ${sim.nome}`}
                    onPress={() => onTrocarSimilar(sim.produto_id)}
                    style={s.linkTrocar}
                  >
                    <Text style={s.linkTrocarTexto}>Trocar por similar</Text>
                  </Pressable>
                ) : null}
              </View>
            ))}
          </View>
        ) : null}
        <View style={s.linhaDupla}>
          <View style={{ gap: 6, maxWidth: '100%' }}>
            <Text style={s.rotulo}>EMBALAGEM</Text>
            <ScrollView ref={faixa} onLayout={(e) => setJanela(e.nativeEvent.layout.width)} horizontal keyboardShouldPersistTaps="handled">
              <Segmentado
                testID="popup-item-embalagem"
                rotuloAcessivel={`Embalagem de ${p.description}`}
                style={{ width: largura }}
                valor={String(idx)}
                opcoes={embalagens}
                onChange={(novo) => {
                  setIdx(Number(novo));
                  setQtd(quantidadeAoTrocarMedida(qtd, medidas[Number(novo)]?.unidade, ambiente.fracaoLiberada()));
                }}
              />
            </ScrollView>
          </View>
          <View style={s.colunaEstoque}>
            <Text style={[s.rotulo, { textAlign: 'right' }]}>ESTOQUE</Text>
            <View style={[s.caixaEstoque, risco && s.caixaEstoqueRisco]} testID="popup-item-estoque" accessible accessibilityLabel={`Estoque ${numeroDoEstoque(estoque)} ${medida.unidade}${risco ? `. ${TEXTO_RISCO_DE_RUPTURA}` : ''}`}>
              <Text style={[s.numeroEstoque, risco && { color: colors.accentInk }]}>{numeroDoEstoque(estoque)}</Text>
            </View>
            {risco ? (
              <View style={s.risco} testID="popup-item-risco">
                <Icon name="alert" size={14} color={colors.accentInk} />
                <Text style={s.riscoTexto}>{TEXTO_RISCO_DE_RUPTURA}</Text>
              </View>
            ) : null}
          </View>
        </View>
        <View style={s.linhaDupla}>
          <View style={{ gap: 6 }}>
            <Text style={s.rotulo}>QUANTIDADE</Text>
            <Passo editavel valor={qtd} {...propsDoPassoDaQuantidade(medida.unidade, ambiente.fracaoLiberada())} onChange={setQtd} rotulo={`Quantidade de ${nome}`} rotuloDiminuir={`Diminuir ${nome}`} rotuloAumentar={`Aumentar ${nome}`} desligadoAumentar={p.price_cents === null} testID="popup-item-qtd" />
          </View>
          <View style={{ gap: 6, flexGrow: 1, flexBasis: Math.ceil(132 * Math.max(1, fontScale)), maxWidth: '100%' }}>
            <Text style={s.rotulo}>DESC./ACRÉSC.</Text>
            <View style={acima ? s.bordaDeAlerta : undefined}>
              <AjusteDoItem
                k={`popup-${p.erp_code}`}
                nome={nome}
                p={p}
                ajuste={ajuste}
                equivalente={linha?.equivalente ?? null}
                onAjuste={(aj) => setAjuste({ ...aj, ...(ajuste.aplicacao_marcada !== undefined ? { aplicacao_marcada: ajuste.aplicacao_marcada } : {}), ...(ajuste.aplicacao_retrato ? { aplicacao_retrato: ajuste.aplicacao_retrato } : {}) })}
              />
            </View>
            {acima && maximoPct !== null ? (
              <Text style={s.maximo} testID="popup-item-maximo">
                {textoDoMaximo(maximoPct)}
              </Text>
            ) : null}
          </View>
        </View>
        {p.applications ? <CaixaAplicacao testID="popup-item-aplicacao" marcada={Boolean(linha?.aplicacao_marcada)} onPress={() => setAjuste(alternarAplicacao(ajuste, Boolean(linha?.aplicacao_marcada)))} nome={nome} /> : null}
        {linha ? (
          <View style={s.totais} testID="popup-item-totais">
            {linhasTot.map((l) => (
              <View key={l.id} style={s.linhaTot}>
                <Text style={s.totRotulo}>{l.rotulo}</Text>
                <Text style={s.totValor}>{l.valor}</Text>
              </View>
            ))}
            <View style={[s.linhaTot, s.totalDoItem]}>
              <Text style={s.totRotuloForte}>{ROTULO_VALOR_FINAL}</Text>
              <Text style={s.totTotal} testID="popup-item-total">
                {formatBRL(linha.total_cents)}
              </Text>
            </View>
          </View>
        ) : null}
        <Botao testID="popup-item-confirmar" nivel="principal" quebrarLinha rotulo={inicial.reabrindo ? ROTULOS_DO_POPUP.salvar : ROTULOS_DO_POPUP.adicionar} desligado={!quantidadeConfirmavel(qtd, medida.unidade, ambiente.fracaoLiberada()) || p.price_cents === null} onPress={() => onConfirmar({ idx, qtd, ajuste })} />
        {inicial.reabrindo ? (
          <Pressable testID="popup-item-remover" accessibilityRole="button" accessibilityLabel={ROTULOS_DO_POPUP.remover} onPress={onRemover} style={s.remover}>
            <Text style={s.removerTexto}>{ROTULOS_DO_POPUP.remover}</Text>
          </Pressable>
        ) : null}
      </View>
    </Folha>
  );
}

const s = StyleSheet.create({
  remover: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  removerTexto: { ...fonte.semibold, fontSize: 16, color: colors.danger },
  sub: { ...fonte.mono, fontSize: 12, color: colors.ink2 },
  caixaSemEstoque: { backgroundColor: colors.warningBg, borderColor: colors.warning, borderWidth: 1, borderRadius: 10, padding: 10, gap: 4 },
  seloSemEstoque: { backgroundColor: colors.surface, borderColor: colors.warning, borderWidth: 1, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  seloSemEstoqueTexto: { ...t.label, color: colors.warning },
  previsaoTitulo: { ...fonte.semibold, fontSize: 12, color: colors.warningInk },
  previsaoSub: { ...fonte.body, fontSize: 12, color: colors.warningInk },
  caixaSimilares: { backgroundColor: colors.surface, borderColor: colors.line, borderWidth: 1, borderRadius: 12, padding: 10, gap: 8 },
  linhaSimilar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, borderTopWidth: 1, borderTopColor: colors.lineSoft, paddingTop: 6 },
  similarTitulo: { ...t.sub, ...fonte.semibold, color: colors.ink },
  similarSub: { ...fonte.body, fontSize: 12, color: colors.ink2 },
  linkTrocar: { minHeight: ALVO_TOQUE, minWidth: ALVO_TOQUE, maxWidth: '50%', justifyContent: 'center', paddingHorizontal: 6 },
  linkTrocarTexto: { ...fonte.semibold, fontSize: 12, color: colors.accentInk, textAlign: 'center' },
  colunaEstoque: { alignItems: 'flex-end', marginLeft: 'auto', gap: 6 },
  caixaEstoque: { width: 84, height: 48, borderRadius: 12, borderWidth: 1, borderColor: colors.lineStrong, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  caixaEstoqueRisco: { backgroundColor: colors.accentSoft, borderColor: colors.accentInk },
  numeroEstoque: { ...fonte.semibold, fontSize: 16, color: colors.ink, fontVariant: ['tabular-nums'] },
  risco: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  riscoTexto: { ...fonte.semibold, fontSize: 12, color: colors.accentInk },
  rotulo: t.rotulo,
  linhaDupla: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, alignItems: 'flex-start', justifyContent: 'space-between' },
  maximo: { ...fonte.semibold, fontSize: 12, color: colors.danger },
  bordaDeAlerta: { borderWidth: 2, borderColor: colors.danger, borderRadius: 14 },
  totais: { backgroundColor: colors.surface, borderColor: colors.line, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 4 },
  linhaTot: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, justifyContent: 'space-between', alignItems: 'center', minHeight: 36 },
  totalDoItem: { borderTopWidth: 1, borderTopColor: colors.line },
  totRotulo: { ...fonte.body, fontSize: 14, color: colors.ink2 },
  totRotuloForte: { ...fonte.semibold, fontSize: 14, color: colors.ink },
  totValor: { ...fonte.semibold, fontSize: 14, color: colors.ink, fontVariant: ['tabular-nums'], marginLeft: 'auto', textAlign: 'right', maxWidth: '100%' },
  totTotal: { ...t.number, marginLeft: 'auto', textAlign: 'right', maxWidth: '100%' },
});
