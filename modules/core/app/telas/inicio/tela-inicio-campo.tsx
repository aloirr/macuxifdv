/** Início do Campo (T-0170). Metas e produtividade do próprio perfil na moldura comum aos dois aplicativos. */
import { Cartao, colors, fonte, Icon, Pressionavel, ProgressBar, space, type as t, useSinoCabecalho } from '@macuxi/ui/mobile';
import type { ReactNode } from 'react';
import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { EscalaInicio } from './escala-inicio';
import type { CardMetaInicio, IndicadorInicio } from './inicio-campo';
import { MolduraInicio } from './moldura-inicio';
import { useInicioCampo, type VisaoInicioCampo } from './usar-inicio-campo';

export interface PropsTelaInicioCampo {
  /** Só para quem não tem o `ProvedorSinoCabecalho`: o sino com o balão (recebe `useInicioCampo().sino.total`). */
  sino?: (novos: number) => ReactNode;
  onAbrirPerformance: () => void;
  onPerfil: () => void;
  /** Avisos do shell logo abaixo do painel (ex.: módulo desativado com itens na fila). */
  avisos?: ReactNode;
}

export function TelaInicioCampo({ sino, onAbrirPerformance, onPerfil, avisos }: PropsTelaInicioCampo) {
  const v = useInicioCampo();
  const sinoDoCabecalho = useSinoCabecalho();
  if (!v) return null;
  return (
    <MolduraInicio
      nome={v.nome}
      foto={v.foto ?? null}
      saudacao={v.saudacao}
      data={v.data}
      detalhe={v.frase ? `“${v.frase}”` : null}
      citacao
      sino={sinoDoCabecalho ?? sino?.(v.sino.total)}
      onPerfil={onPerfil}
    >
      {(esc) => <ConteudoCampo v={v} esc={esc} avisos={avisos} onAbrirPerformance={onAbrirPerformance} />}
    </MolduraInicio>
  );
}

function ConteudoCampo({ v, esc, avisos, onAbrirPerformance }: Pick<PropsTelaInicioCampo, 'avisos' | 'onAbrirPerformance'> & { v: VisaoInicioCampo; esc: EscalaInicio }) {
  const s = useMemo(() => estilos(esc), [esc]);
  const pares = [v.metas.slice(0, 2), v.metas.slice(2, 4)].filter((p) => p.length > 0);
  return (
    <>
      {avisos}
      <Text style={s.h2} accessibilityRole="header">
        Metas do mês
      </Text>
      <View style={pares.length ? s.grade : undefined}>
        {pares.map((par, i) => (
          <View key={i} style={s.parLinha}>
            {par.map((c) => (
              <CartaoMeta key={c.indicador} c={c} s={s} e={esc} />
            ))}
          </View>
        ))}
      </View>
      <Pressionavel testID="inicio.produtividade.abrir" accessibilityRole="button" accessibilityLabel="Produtividade. Abrir a Performance" hitSlop={{ top: 8, bottom: 8 }} onPress={onAbrirPerformance} style={s.linhaTitulo}>
        <Text style={s.h2} accessibilityRole="header">
          Produtividade
        </Text>
        <Icon name="chevron" size={22} color={colors.ink} />
      </Pressionavel>
      <Cartao testID="inicio.produtividade" preenchimento={esc.produtividade.preenchimento} style={s.produtividade}>
        <View style={s.gradeProd}>
          {v.produtividade.map((p, i) => (
            <IndicadorDoInicio key={p.indicador} p={p} divisor={i % esc.colunasProdutividade !== 0} s={s} />
          ))}
        </View>
      </Cartao>
    </>
  );
}

const leituraDaMeta = (c: CardMetaInicio): string =>
  [c.titulo, c.meta ? `${c.real} de ${c.meta}` : c.real, c.percentual ? `${c.percentual} da meta` : null, c.rodape ? `${c.rodape.rotulo} ${c.rodape.valor}` : null].filter(Boolean).join(', ');

function CartaoMeta({ c, s, e }: { c: CardMetaInicio; s: Estilos; e: EscalaInicio }) {
  // MC-0016: barra de meta no Sol laranja #C2540A (colors.grafico); a situação fica no percentual, em ink ou danger
  const corDoTom = c.tom === 'batida' ? colors.ink : colors.danger;
  return (
    <View style={s.celula} testID={`inicio.meta.${c.indicador}`} accessible accessibilityLabel={leituraDaMeta(c)}>
      <Cartao gap={e.cartao.gap} preenchimento={e.cartao.preenchimento} style={{ flexGrow: 1, justifyContent: 'space-evenly' }}>
        <View style={s.linhaBarra}>
          <Text style={s.rotuloMeta}>
            {c.titulo}
          </Text>
          {c.percentual ? (
            <Text style={[s.percentual, { color: corDoTom }]} importantForAccessibility="no">
              {c.percentual}
            </Text>
          ) : null}
        </View>
        <View style={s.valores}>
          <Text style={s.real}>{c.real}</Text>
          {c.meta ? <Text style={s.meta}>/ {c.meta}</Text> : null}
        </View>
        {c.percentual ? <ProgressBar pct={c.barra * 100} color={colors.grafico} height={e.cartao.barra} rotulo={`${c.titulo}: ${c.percentual} da meta`} /> : null}
        {c.rodape ? (
          <View style={s.rodape}>
            <Text style={s.sub}>{c.rodape.rotulo}</Text>
            <Text style={s.valorRodape}>{c.rodape.valor}</Text>
          </View>
        ) : null}
      </Cartao>
    </View>
  );
}

function IndicadorDoInicio({ p, divisor, s }: { p: IndicadorInicio; divisor: boolean; s: Estilos }) {
  const fora = p.ponto === 'fora';
  const leitura = [p.titulo, p.valor === '—' ? 'sem dado' : p.valor, p.ponto === 'dentro' ? 'dentro da meta' : fora ? 'fora da meta' : null].filter(Boolean).join(', ');
  return (
    <View style={[s.indicador, divisor && s.indicadorComDivisor]} accessible accessibilityLabel={leitura} testID={`inicio.produtividade.${p.indicador}`}>
      <Text style={s.sub}>
        {p.titulo}
      </Text>
      <View style={s.linhaValor}>
        {p.ponto ? <View style={[s.ponto, { backgroundColor: fora ? colors.grafico : colors.success }]} /> : null}
        <Text style={s.valorIndicador}>{p.valor}</Text>
      </View>
    </View>
  );
}

type Estilos = ReturnType<typeof estilos>;

/** Estilos do Início para uma escala (`escala-inicio.ts`): letra, espaços e alturas saem do fator que faz a tela caber. */
function estilos(e: EscalaInicio) {
  const f = e.fonte;
  return StyleSheet.create({
    h2: { ...t.h2, fontSize: f.h2 },
    linhaTitulo: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: e.meio.linhaTitulo, gap: space.md },
    // As duas linhas de metas e a produtividade dividem a sobra sem reduzir a altura do conteúdo.
    grade: { flexGrow: 2, gap: e.meio.gap },
    parLinha: { flexDirection: 'row', flexGrow: 1, flexShrink: 0, gap: e.meio.gap },
    celula: { flex: 1 },
    // Realizado e meta quebram em 2 linhas quando não cabem na largura do cartão (nunca cortam o valor)
    valores: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: space.xs },
    rotuloMeta: { ...t.label, flexGrow: 1, flexShrink: 1, fontSize: f.label },
    real: { ...t.number, fontSize: f.real },
    meta: { ...fonte.body, fontSize: f.meta, color: colors.ink2 },
    linhaBarra: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.xs },
    percentual: { ...fonte.semibold, fontSize: f.percentual, fontVariant: ['tabular-nums'] },
    rodape: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.xs, justifyContent: 'space-between', alignItems: 'center' },
    sub: { ...t.sub, fontSize: f.sub },
    valorRodape: { ...fonte.semibold, fontSize: f.valorRodape, color: colors.ink, fontVariant: ['tabular-nums'] },
    produtividade: { flexGrow: 1 },
    gradeProd: { flexGrow: 1, alignContent: 'space-evenly', flexDirection: 'row', flexWrap: 'wrap', rowGap: e.produtividade.gapLinhas },
    indicador: { width: e.colunasProdutividade === 3 ? '33.333%' : e.colunasProdutividade === 2 ? '50%' : '100%', paddingHorizontal: space.xs, gap: space.xxs },
    indicadorComDivisor: { borderLeftWidth: 1, borderLeftColor: colors.line },
    linhaValor: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
    ponto: { width: 8, height: 8, borderRadius: 4 },
    valorIndicador: { ...t.number, fontSize: f.valorIndicador },
  });
}
