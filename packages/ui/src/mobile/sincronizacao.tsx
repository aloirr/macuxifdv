/**
 * RN-CORE-23 item 1: botão "Sincronizar" com hora e fila no Início e no
 * Perfil (Campo e Gestão). O shell (apps/mobile) monta o `SincronizacaoProvider` com o agendador único do app
 * (`criarAgendadorSync`, atualizacao.ts) e o estado do motor; o botão e o `useAtualizacaoAutomatica` das telas leem daqui.
 * O kit não depende do platform-sdk: o shell traduz o estado do motor para `ValorSincronizacao`.
 */
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import type { AgendadorSync, EstadoAgendadorSync } from './atualizacao';
import { desenhoBotaoSincronizar, desenhoSeloAtualizacao, horaLateralDoInicio, textoUltimaSincronizacao } from './atualizacao';
import { folgaDeToque } from './componentes';
import { Icon } from './icon';
import { Pressionavel, useReduzirMovimento } from './movimento-rn';
import {
  ACAO_LEITOR_SYNC_COMPLETA,
  ANEL_SEGURAR,
  criarAvisoIntervalo,
  criarControleSegurar,
  desenhoSegurar,
  dicaDoSegurar,
  modoDoSegurar,
  ROTULO_ACESSIVEL_SYNC,
  TEXTOS_SYNC_COMPLETA,
  type ForcaVibracao,
  type ModoSegurar,
} from './sincronizacao-completa';
import { ALTURA, colors, fonte, space, type as t } from './theme';
import { Button } from './ui';

export interface ValorSincronizacao {
  agendador: AgendadorSync;
  /** Estado do agendador (puxando). */
  estado: EstadoAgendadorSync;
  /** `sincronizado_em` do motor (ISO) ou null. */
  sincronizadoEm: string | null;
  /** Itens na fila do aparelho (pendentes e com falha). */
  naFila: number;
  /** O motor está sincronizando (qualquer motivo). */
  sincronizando: boolean;
  /** Sem conexão. */
  semSinal: boolean;
  /** Fuso do tenant (exibição da hora). */
  tz: string;
  /** R-20261115-100000: segurar 10 s. Ausente = o botão não oferece o segurar (sem dica, sem ação do leitor). */
  sincronizarCompleta?: () => void;
  /** Vibração do segurar (o shell usa expo-haptics; o kit não depende dele). */
  vibrar?: (forca: ForcaVibracao) => void;
  /** Com o popup aberto, só ele apresenta o progresso. */
  completaEmCurso?: boolean;
}

const Ctx = createContext<ValorSincronizacao | null>(null);

export function SincronizacaoProvider({ value, children }: { value: ValorSincronizacao | null; children: ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** Sincronização do app; `null` fora do shell (ex.: testes de tela, BKO). */
export function useSincronizacao(): ValorSincronizacao | null {
  return useContext(Ctx);
}

/**
 * Botão "Sincronizar" + "Última às hh:mm · N na fila" (envio da fila + pull na hora, no máximo 1 vez a cada 30 s).
 * T-0076 (referência do Início aprovada no R-20261104-164000): botão de 52 dp na largura toda (é o único botão do Início)
 * e a linha de situação CENTRALIZADA logo abaixo. Sem sinal, o botão fica "Sem sinal" desabilitado e o motivo vai numa
 * linha própria, acima da situação. O Perfil mantém esse desenho. Nos dois Inícios a hora e a fila ficam ao lado do botão.
 *
 * RD-0008 (T-0124): `avisoDados` = o aviso único de dado antigo do Início ("Dados de 06/11, 6h28", "Sincronize para ver as
 * vendas"), texto pronto do shell. Com ele, a linha de situação fica `⟳ {aviso} · N na fila` em `warningInk` (ícone sync de
 * 14, mesma linha, centralizada), testID `{testID}-aviso-dados` no texto; a linha continua `{testID}-situacao`. Sem ele
 * (null/undefined/vazio), nada muda. O Perfil não passa.
 *
 * R-20261115-100000 (docs/design/sync-completa/spec.md): toque = parcial (`agendador.puxar()`, fila + pedidos e clientes).
 * Com `sincronizarCompleta` no provider, segurar 10 s = completa: depois de 500 ms o anel de 22 dp toma o lugar do ícone e o
 * rótulo conta "Continue segurando · N s"; vibra leve no início do anel e média aos 10 s, quando a completa dispara na hora
 * (mesmo com o dedo no botão). Soltar antes = toque normal. A linha `{testID}-dica` (abaixo da situação) diz que dá para
 * segurar. Leitor de tela: ação "Sincronização completa". Sem sinal ou ocupado: desabilitado, segurar nada faz.
 *
 * R-20261115-130000: a completa dentro do intervalo mínimo (`agendador.liberarManual()` = false) não abre o popup nem vibra
 * média; mostra a linha `{testID}-aviso-intervalo` ("Dados atualizados agora há pouco…"), no mesmo padrão da linha
 * `{testID}-sem-sinal` (`t.small`, `warningInk`, centralizada, logo abaixo do botão), anunciada pelo leitor de tela e que some
 * sozinha em `AVISO_INTERVALO_MS` (5 s). O toque normal bloqueado segue em silêncio.
 */
export function BotaoSincronizar({
  testID = 'sincronizar',
  variant = 'dark',
  compacto,
  progressoExterno = false,
  avisoDados,
}: {
  testID?: string;
  variant?: 'dark' | 'outline' | 'accent';
  /** Início de Campo e Gestão. A escala e a hora local vêm do Core. */
  compacto?: { altura: number; fonte: number; ultima: string | null };
  /** O Perfil já mostra o percentual da parcial. Preservar hora e fila sem outro indicador. */
  progressoExterno?: boolean;
  /** RD-0008: aviso de dado antigo, já no fuso do tenant; troca "Última sincronização…" e mantém o "N na fila". */
  avisoDados?: string | null;
}) {
  const s = useSincronizacao();
  const reduzir = useReduzirMovimento();
  const [segurandoMs, setSegurandoMs] = useState<number | null>(null);
  const [avisoIntervalo, setAvisoIntervalo] = useState(false);
  const aviso = useMemo(() => criarAvisoIntervalo({ aoMudar: setAvisoIntervalo }), []);
  useEffect(() => () => aviso.desligar(), [aviso]);
  const ocupado = Boolean(s && (s.estado.puxando || s.sincronizando || s.completaEmCurso));
  const modo: ModoSegurar = s ? modoDoSegurar({ temCompleta: Boolean(s.sincronizarCompleta), semSinal: s.semSinal, ocupado }) : 'nenhum';
  // o controle lê sempre o valor mais novo (o provider muda a cada passo do motor)
  const atual = useRef({ s, modo });
  atual.current = { s, modo };
  const controle = useMemo(
    () =>
      criarControleSegurar({
        modo: () => atual.current.modo,
        parcial: () => void atual.current.s?.agendador.puxar(),
        completa: () => atual.current.s?.sincronizarCompleta?.(),
        liberar: () => atual.current.s?.agendador.liberarManual() ?? false,
        bloqueada: () => aviso.mostrar(),
        vibrar: (forca) => atual.current.s?.vibrar?.(forca),
        aoMudar: setSegurandoMs,
        passoMs: reduzir ? 250 : 50,
      }),
    [reduzir, aviso],
  );
  useEffect(() => () => controle.desligar(), [controle]);
  useEffect(() => {
    if (modo !== 'segurar') controle.desligar();
  }, [modo, controle]);

  // O popup do shell já apresenta a operação. Os hooks acima mantêm o bloqueio do toque e encerram o contador.
  if (!s || s.completaEmCurso) return null;
  const d = desenhoBotaoSincronizar({ semSinal: s.semSinal, sincronizadoEm: s.sincronizadoEm, naFila: s.naFila, tz: s.tz, avisoDados });
  const g = desenhoSegurar(modo === 'segurar' ? segurandoMs : null, { reduzirMovimento: reduzir });
  const dica = dicaDoSegurar({ modo, segurando: g.anel });
  const oferece = modo === 'segurar';
  // O aviso tem seu próprio texto acessível, inclusive quando o progresso ocupa o lugar da ação.
  const rotuloAcessivel = oferece ? ROTULO_ACESSIVEL_SYNC : undefined;
  const lateral = compacto && horaLateralDoInicio(compacto.ultima, s.naFila, d.tom);
  const botao = progressoExterno && s.sincronizando ? null : (
    <Button
      testID={testID}
      label={compacto && g.rotulo ? `Segure · ${g.segundosRestantes} s` : g.rotulo ?? d.rotulo}
      accessibilityLabel={rotuloAcessivel}
      icon="sync"
      desenharIcone={g.anel ? (cor) => <AnelSegurar cor={cor} progresso={g.progresso} /> : undefined}
      variant={variant}
      height={compacto?.altura ?? ALTURA.principal}
      loading={ocupado}
      disabled={s.semSinal}
      onPressIn={() => controle.pressionar()}
      onPressOut={() => controle.soltar()}
      onPress={() => controle.tocar()}
      accessibilityActions={oferece ? [{ name: ACAO_LEITOR_SYNC_COMPLETA, label: TEXTOS_SYNC_COMPLETA.acao }] : undefined}
      onAccessibilityAction={oferece ? (e) => (e.nativeEvent.actionName === ACAO_LEITOR_SYNC_COMPLETA ? controle.acaoDoLeitor() : undefined) : undefined}
    />
  );
  return (
    <View style={{ gap: 6 }} testID={`${testID}-bloco`}>
      {lateral ? (
        <View style={styles.linhaInicio}>
          {botao ? <View style={styles.botaoInicio}>{botao}</View> : null}
          <Text
            style={[t.small, { fontSize: compacto.fonte }]}
            testID="inicio.ultima-sincronizacao"
            accessibilityLabel={d.situacao}
            accessibilityLiveRegion="polite">
            {lateral}
          </Text>
        </View>
      ) : botao}
      {d.aviso ? (
        <Text style={[t.small, { color: colors.warningInk, textAlign: 'center' }]} testID={`${testID}-sem-sinal`} accessibilityLiveRegion="polite">
          {d.aviso}
        </Text>
      ) : null}
      {avisoIntervalo ? (
        <Text style={[t.small, { color: colors.warningInk, textAlign: 'center' }]} testID={`${testID}-aviso-intervalo`} accessibilityLiveRegion="polite" accessibilityRole="alert">
          {TEXTOS_SYNC_COMPLETA.bloqueada}
        </Text>
      ) : null}
      {lateral ? null : d.tom === 'atencao' ? (
        <View style={styles.linhaAviso} testID={`${testID}-situacao`} accessible accessibilityLabel={d.situacao} accessibilityLiveRegion="polite">
          <Icon name="sync" size={14} color={colors.warningInk} />
          <Text style={[t.small, { color: colors.warningInk, ...fonte.semibold, flexShrink: 1, textAlign: 'center' }]} testID={`${testID}-aviso-dados`}>
            {d.situacao}
          </Text>
        </View>
      ) : (
        <Text style={[t.small, { color: colors.ink2, textAlign: 'center' }]} testID={`${testID}-situacao`} accessibilityLabel={d.situacao} accessibilityLiveRegion="polite">
          {textoUltimaSincronizacao(s.sincronizadoEm, s.naFila, s.tz, 'curto')}
        </Text>
      )}
      {dica && !compacto && botao ? (
        <Text style={[t.small, { color: colors.ink2, textAlign: 'center' }]} testID={`${testID}-dica`}>
          {dica}
        </Text>
      ) : null}
    </View>
  );
}

/** Anel do segurar (22 dp, traço 3): trilho na cor do texto do botão a 30% e o progresso na cor cheia, a partir do topo. */
function AnelSegurar({ cor, progresso }: { cor: string; progresso: number }) {
  const { tamanho, traco, opacidadeTrilho } = ANEL_SEGURAR;
  const r = (tamanho - traco) / 2;
  const volta = 2 * Math.PI * r;
  const c = tamanho / 2;
  return (
    <Svg width={tamanho} height={tamanho} viewBox={`0 0 ${tamanho} ${tamanho}`} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Circle cx={c} cy={c} r={r} stroke={cor} strokeOpacity={opacidadeTrilho} strokeWidth={traco} fill="none" />
      <Circle
        cx={c}
        cy={c}
        r={r}
        stroke={cor}
        strokeWidth={traco}
        fill="none"
        strokeLinecap="round"
        strokeDasharray={`${volta} ${volta}`}
        strokeDashoffset={volta * (1 - progresso)}
        transform={`rotate(-90 ${c} ${c})`}
      />
    </Svg>
  );
}

/**
 * Selo da hora da última sincronização. No app, o selo não mostra "Atualizando…" nem "Sem resposta" (R-20261120-062537);
 * no Campo, a hora fica só no Início.
 *
 * Desenho: pílula de 32 dp (alvo de 48 dp com `hitSlop`), borda `line` e fundo `surface`; em "Sem sinal", fundo
 * `warningBg` e texto `warningInk` semibold. O toque tenta sincronizar.
 */
export function SeloAtualizacao({
  testID = 'selo-atualizacao',
  semRede = false,
  onSincronizar,
  atualizadoEm,
  tz,
  sobreFaixa = false,
}: {
  testID?: string;
  /** Falha de rede detectada na tela. */
  semRede?: boolean;
  /** Mesmo efeito do puxar para baixo (a tela passa `auto.puxar` + nova tentativa da consulta). */
  onSincronizar: () => void;
  /** @deprecated Mantido para telas antigas. O selo sempre chama onSincronizar. */
  onAbrirPerfil?: () => void;
  /** Hora da última sincronização, quando não há provider (testes de tela). */
  atualizadoEm?: number | string | null;
  tz?: string;
  /** @deprecated Compatibilidade com a faixa antiga. Use a linha clara do `CabecalhoTela`. */
  sobreFaixa?: boolean;
}) {
  const s = useSincronizacao();
  const d = desenhoSeloAtualizacao({
    atualizadoEm: s ? s.sincronizadoEm : atualizadoEm,
    tz: tz ?? s?.tz,
    modoSemSinal: s?.semSinal ?? false,
    semRede,
  });
  const atencao = d.tom === 'atencao';
  const cor = atencao ? colors.warningInk : sobreFaixa ? colors.faixaSub : colors.ink2;
  return (
    <Pressionavel
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={d.rotuloAcessivel}
      accessibilityHint={d.dica}
      hitSlop={{ top: folgaDeToque(32), bottom: folgaDeToque(32), left: 6, right: 6 }}
      onPress={() => onSincronizar()}
      style={[styles.selo, sobreFaixa && styles.seloFaixa, atencao && styles.seloAtencao]}>
      <Icon name={d.icone} size={14} color={cor} />
      <Text style={[t.small, styles.seloTexto, { color: cor }, atencao && { ...fonte.semibold }]} numberOfLines={1} testID={`${testID}-texto`}>
        {d.texto}
      </Text>
    </Pressionavel>
  );
}

const styles = StyleSheet.create({
  // Se a fonte ampliada exigir mais espaço, a hora passa abaixo e o botão ocupa a linha.
  linhaInicio: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.md, rowGap: space.xs },
  botaoInicio: { flexGrow: 1, flexShrink: 0 },
  selo: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 32, paddingHorizontal: 12, borderRadius: 999, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface },
  seloFaixa: { borderColor: colors.faixaTrilho, backgroundColor: 'transparent' },
  seloAtencao: { borderColor: colors.warningBg, backgroundColor: colors.warningBg },
  seloTexto: { fontVariant: ['tabular-nums'] },
  linhaAviso: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, minHeight: 20 },
});
